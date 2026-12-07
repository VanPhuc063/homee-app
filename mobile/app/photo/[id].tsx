import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, uploadFixPhoto } from '@/api/client';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { Feather } from '@/components/Feather';
import { launchImageLibrary } from '@/imagePicker';
import { goBack } from '@/navigation/BackButton';
import { mediaOpenUrl, mediaThumbUrl } from '@/media';
import {
  REVIEW_META,
  hhmm,
  initials,
  pinColor,
  shortDayLabel,
  stepTitle,
  type EvidenceReview,
  type PersonRef,
  type PhotoComment,
  type PhotoDetail,
} from '@/reports/photoTypes';
import { CHIP_HIT_SLOP, HIT_SLOP, colors, roleLabel } from '@/theme';

const DARK = '#0E1411';
const ROLE_TINT: Record<string, { fg: string; bg: string }> = {
  OWNER: { fg: '#2563EB', bg: '#EFF6FF' },
  SUPERVISOR: { fg: '#7C3AED', bg: '#F5F3FF' },
  MAIN_CONTRACTOR: { fg: '#16A34A', bg: '#F0FDF4' },
  SUB_CONTRACTOR: { fg: '#D97706', bg: '#FFFBEB' },
};

/**
 * Xem 1 ảnh báo cáo: ghim đánh số trên ảnh (chạm "📍" rồi chạm vào ảnh để ghim), tag bước / vị trí /
 * người, đánh giá Đạt / Cần sửa / Chưa đạt cho riêng ảnh này, bình luận theo ghim + trả lời, và ô
 * "Ảnh sau khi sửa" để thầu gửi ảnh đã khắc phục cho từng ghim.
 */
export default function PhotoViewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  const photoRef = useRef<View>(null);

  const [showPins, setShowPins] = useState(true);
  const [pinMode, setPinMode] = useState(false);
  const [draftPin, setDraftPin] = useState<{ x: number; y: number } | null>(null);
  const [replyTo, setReplyTo] = useState<PhotoComment | null>(null);
  const [text, setText] = useState('');
  const [editLoc, setEditLoc] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  const q = useQuery({ queryKey: ['evidence', id], queryFn: () => api<PhotoDetail>(`/evidence/${id}`), enabled: !!id });
  const d = q.data;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['evidence', id] });
    qc.invalidateQueries({ queryKey: ['photo-day'] });
    qc.invalidateQueries({ queryKey: ['defects'] });
  };

  const review = useMutation({
    mutationFn: (r: EvidenceReview | null) => api(`/evidence/${id}/review`, { method: 'PUT', body: { review: r } }),
    onSuccess: refresh,
    onError: (e) => Alert.alert('Lỗi', (e as Error).message),
  });
  const location = useMutation({
    mutationFn: (tag: string | null) => api(`/evidence/${id}/location`, { method: 'PUT', body: { locationTag: tag } }),
    onSuccess: () => {
      setEditLoc(null);
      refresh();
    },
    onError: (e) => Alert.alert('Lỗi', (e as Error).message),
  });
  const send = useMutation({
    mutationFn: () =>
      api(`/evidence/${id}/comments`, {
        method: 'POST',
        body: {
          body: text.trim(),
          ...(replyTo ? { parentId: replyTo.id } : {}),
          ...(draftPin && !replyTo ? { pinX: draftPin.x, pinY: draftPin.y } : {}),
        },
      }),
    onSuccess: () => {
      setText('');
      setDraftPin(null);
      setPinMode(false);
      setReplyTo(null);
      refresh();
    },
    onError: (e) => Alert.alert('Không gửi được', (e as Error).message),
  });
  const fix = useMutation({
    mutationFn: async (commentId: string) => {
      const res = await launchImageLibrary({ mediaType: 'photo', quality: 0.6 });
      const asset = res.assets?.[0];
      if (res.didCancel || !asset?.uri) return false;
      await uploadFixPhoto(commentId, asset.uri, asset.type ?? 'image/jpeg');
      return true;
    },
    onSuccess: (ok) => ok && refresh(),
    onError: (e) => Alert.alert('Không gửi được ảnh', (e as Error).message),
  });

  if (q.isError) return <ErrorView fullScreen error={q.error} onRetry={q.refetch} />;
  if (!d) return <LoadingView fullScreen />;

  const isContractor = d.myRole === 'MAIN_CONTRACTOR' || d.myRole === 'SUB_CONTRACTOR';
  const pins = d.comments.filter((c) => c.pinNo != null && c.pinX != null && c.pinY != null);
  const openFixes = pins.filter((c) => !c.fixEvidence && c.defect && c.defect.status === 'OPEN').length;
  const commentCount = d.comments.reduce((n, c) => n + 1 + c.replies.length, 0);
  const at = d.takenAt ?? d.createdAt;
  const names = d.members.map((m) => m.name);

  // @ gợi ý tên: chữ cuối đang gõ bắt đầu bằng @
  const mention = text.match(/(?:^|\s)@([^\s@]*)$/);
  const suggestions = mention
    ? d.members.filter((m) => m.name.toLowerCase().includes(mention[1].toLowerCase())).slice(0, 5)
    : [];
  const insertMention = (p: PersonRef) => {
    setText((t) => t.replace(/@([^\s@]*)$/, `@${p.name} `));
    inputRef.current?.focus();
  };

  // Toạ độ chạm theo trang (pageX/Y) trừ vị trí khung ảnh — locationX/Y trên web tính theo phần tử
  // con bị chạm (ảnh/ghim) nên không tin được.
  const onPhotoPress = (e: { nativeEvent: { pageX: number; pageY: number } }) => {
    if (!pinMode) return;
    const { pageX, pageY } = e.nativeEvent;
    photoRef.current?.measure((_x, _y, w, h, px, py) => {
      if (!w || !h) return;
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      setDraftPin({ x: clamp((pageX - px) / w), y: clamp((pageY - py) / h) });
      setShowPins(true);
      inputRef.current?.focus();
    });
  };

  const canSend = !!text.trim() && !send.isPending;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Header tối như mockup */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => goBack(router, `/project/${d.projectId}/reports`)} hitSlop={HIT_SLOP} style={{ paddingRight: 10 }}>
          <Feather name="chevron-left" size={26} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.hTitle} numberOfLines={1}>
            {stepTitle(d.step)}
          </Text>
          <Text style={styles.hSub}>
            Ảnh {d.position.index}/{d.position.total} · {shortDayLabel(new Date(at))}
          </Text>
        </View>
        {pins.length > 0 && (
          <TouchableOpacity style={styles.hBtn} onPress={() => setShowPins((v) => !v)} hitSlop={CHIP_HIT_SLOP}>
            <Text style={styles.hBtnText}>{showPins ? 'Ẩn ghim' : 'Hiện ghim'}</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 16 }}>
        {/* Ảnh + ghim */}
        <Pressable
          ref={photoRef}
          style={styles.photoBox}
          onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          onPress={onPhotoPress}
        >
          <Image source={{ uri: mediaThumbUrl(d.objectKey) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
          {d.type === 'VIDEO' && (
            <TouchableOpacity style={styles.playBig} onPress={() => Linking.openURL(mediaOpenUrl(d.objectKey))}>
              <Feather name="play" size={26} color="#fff" />
            </TouchableOpacity>
          )}
          {showPins &&
            pins.map((c) => (
              <Pin key={c.id} no={c.pinNo!} x={c.pinX!} y={c.pinY!} color={pinColor(c.pinNo!, !!c.fixEvidence)} w={box.w} h={box.h} />
            ))}
          {draftPin && <Pin no={(pins.length ? Math.max(...pins.map((p) => p.pinNo!)) : 0) + 1} x={draftPin.x} y={draftPin.y} color="#111827" w={box.w} h={box.h} dashed />}
          {pinMode && !draftPin && (
            <View style={styles.pinHint} pointerEvents="none">
              <Text style={styles.pinHintText}>Chạm vào chỗ cần ghim trên ảnh</Text>
            </View>
          )}
          {d.position.prevId && (
            <TouchableOpacity style={[styles.nav, { left: 8 }]} onPress={() => router.replace(`/photo/${d.position.prevId}`)}>
              <Feather name="chevron-left" size={22} color="#fff" />
            </TouchableOpacity>
          )}
          {d.position.nextId && (
            <TouchableOpacity style={[styles.nav, { right: 8 }]} onPress={() => router.replace(`/photo/${d.position.nextId}`)}>
              <Feather name="chevron-right" size={22} color="#fff" />
            </TouchableOpacity>
          )}
          <View style={styles.caption} pointerEvents="none">
            <Text style={styles.captionText} numberOfLines={1}>
              Ảnh báo cáo · {d.uploader.name} · {hhmm(at)} · {d.source === 'ZALO' ? 'gửi qua Zalo' : 'gửi trong app'}
            </Text>
          </View>
        </Pressable>

        {/* TAG */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>TAG</Text>
          <View style={styles.tagRow}>
            <Text style={styles.tagLabel}>Bước</Text>
            <View style={styles.chips}>
              <TouchableOpacity style={[styles.chip, styles.chipGreen]} onPress={() => router.push(`/step/${d.step.id}`)}>
                <Text style={[styles.chipText, { color: colors.primary }]} numberOfLines={1}>
                  {stepTitle(d.step)}
                </Text>
              </TouchableOpacity>
              {editLoc != null ? (
                <View style={[styles.chip, styles.locEdit]}>
                  <TextInput
                    value={editLoc}
                    onChangeText={setEditLoc}
                    placeholder="VD: Phòng ngủ"
                    placeholderTextColor={colors.textMuted}
                    autoFocus
                    style={styles.locInput}
                    onSubmitEditing={() => location.mutate(editLoc.trim() || null)}
                    returnKeyType="done"
                  />
                  {location.isPending ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <TouchableOpacity onPress={() => location.mutate(editLoc.trim() || null)} hitSlop={CHIP_HIT_SLOP}>
                      <Feather name="check" size={16} color={colors.primary} />
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <TouchableOpacity style={[styles.chip, styles.chipGrey]} onPress={() => setEditLoc(d.locationTag ?? '')}>
                  <Text style={[styles.chipText, { color: d.locationTag ? colors.text : colors.textMuted }]}>
                    {d.locationTag ?? '+ Vị trí'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
          <View style={styles.tagRow}>
            <Text style={styles.tagLabel}>Người</Text>
            <View style={styles.chips}>
              {d.people.map((p) => (
                <TouchableOpacity key={p.id} style={[styles.chip, styles.chipBlue]} onPress={() => setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@${p.name} `)}>
                  <Text style={[styles.chipText, { color: '#2563EB' }]} numberOfLines={1}>
                    @{p.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.tagRow}>
            <Text style={styles.tagLabel}>Đánh giá</Text>
            <View style={styles.chips}>
              {(Object.keys(REVIEW_META) as EvidenceReview[]).map((r) => {
                const on = d.review === r;
                const busy = review.isPending && review.variables === (on ? null : r);
                return (
                  <TouchableOpacity
                    key={r}
                    disabled={!d.canReview || review.isPending}
                    style={[styles.revBtn, on && { backgroundColor: REVIEW_META[r].bg, borderColor: REVIEW_META[r].bg }, !d.canReview && !on && { opacity: 0.5 }]}
                    onPress={() => review.mutate(on ? null : r)}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={on ? '#fff' : colors.text} />
                    ) : (
                      <Text style={[styles.revText, on && { color: '#fff' }]}>{REVIEW_META[r].label}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          {!d.canReview && <Text style={styles.note}>Chủ nhà hoặc giám sát đánh giá ảnh này.</Text>}
        </View>

        {/* BÌNH LUẬN */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            BÌNH LUẬN ({commentCount})
            {openFixes > 0 && <Text style={styles.fixCount}>{`  ${openFixes} điểm cần sửa · vào danh sách việc của thầu`}</Text>}
          </Text>
          {d.comments.length === 0 && (
            <Text style={styles.note}>Chưa có bình luận. Bấm 📍 để ghim đúng chỗ cần góp ý trên ảnh.</Text>
          )}
          {d.comments.map((c) => (
            <View key={c.id} style={{ marginTop: 14 }}>
              <CommentBlock c={c} names={names} />
              <View style={{ marginLeft: 46 }}>
                {c.replies.map((r) => (
                  <View key={r.id} style={{ marginTop: 10 }}>
                    <CommentBlock c={{ ...r, pinNo: null, fixEvidence: null } as unknown as PhotoComment} small names={names} />
                  </View>
                ))}
                {c.pinNo != null &&
                  (c.fixEvidence ? (
                    <TouchableOpacity style={styles.fixDone} onPress={() => router.push(`/photo/${c.fixEvidence!.id}`)}>
                      <Image source={{ uri: mediaThumbUrl(c.fixEvidence.objectKey) }} style={styles.fixThumb} contentFit="cover" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fixDoneTitle}>Ảnh sau khi sửa</Text>
                        <Text style={styles.fixDoneSub}>
                          {c.fixEvidence.uploader.name} · {hhmm(c.fixEvidence.createdAt)}
                        </Text>
                      </View>
                      <Feather name="chevron-right" size={16} color={colors.primary} />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.fixWait}
                      disabled={!isContractor || fix.isPending}
                      onPress={() => fix.mutate(c.id)}
                    >
                      <View style={styles.fixThumbEmpty}>
                        {fix.isPending && fix.variables === c.id ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <Feather name={isContractor ? 'upload' : 'image'} size={16} color="#9CA3AF" />
                        )}
                      </View>
                      <Text style={styles.fixWaitText}>
                        {isContractor ? 'Gửi ảnh sau khi sửa' : 'Ảnh sau khi sửa · chờ thầu gửi'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                <TouchableOpacity
                  onPress={() => {
                    setReplyTo(c);
                    setDraftPin(null);
                    setPinMode(false);
                    inputRef.current?.focus();
                  }}
                  hitSlop={CHIP_HIT_SLOP}
                  style={{ marginTop: 6, alignSelf: 'flex-start' }}
                >
                  <Text style={styles.replyLink}>Trả lời</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Ô nhập */}
      <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {suggestions.length > 0 && (
          <View style={styles.suggest}>
            {suggestions.map((p) => (
              <TouchableOpacity key={p.id} style={styles.suggestRow} onPress={() => insertMention(p)}>
                <Avatar name={p.name} role={p.role} size={26} />
                <Text style={styles.suggestName}>{p.name}</Text>
                <Text style={styles.suggestRole}>{p.role ? roleLabel[p.role] : ''}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {(replyTo || draftPin || pinMode) && (
          <View style={styles.context}>
            <Text style={styles.contextText} numberOfLines={1}>
              {replyTo
                ? `Trả lời ${replyTo.author.name}`
                : draftPin
                  ? 'Ghim mới trên ảnh — viết nội dung cần sửa'
                  : 'Chạm vào ảnh để đặt ghim'}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setReplyTo(null);
                setDraftPin(null);
                setPinMode(false);
              }}
              hitSlop={CHIP_HIT_SLOP}
            >
              <Feather name="x" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        )}
        <View style={styles.inputRow}>
          <TouchableOpacity
            style={[styles.pinBtn, (pinMode || draftPin) && { borderColor: colors.danger, backgroundColor: '#FEF2F2' }]}
            onPress={() => {
              setReplyTo(null);
              if (pinMode || draftPin) {
                setPinMode(false);
                setDraftPin(null);
              } else {
                setPinMode(true);
                scrollRef.current?.scrollTo({ y: 0, animated: true });
              }
            }}
          >
            <Feather name="map-pin" size={20} color={colors.danger} />
          </TouchableOpacity>
          <TextInput
            ref={inputRef}
            value={text}
            onChangeText={setText}
            placeholder="Viết bình luận, gõ @ để gắn tên…"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            multiline
          />
          <TouchableOpacity style={[styles.sendBtn, !canSend && { opacity: 0.5 }]} disabled={!canSend} onPress={() => send.mutate()}>
            {send.isPending ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="send" size={18} color="#fff" />}
          </TouchableOpacity>
        </View>
        <Text style={styles.footNote}>Người được @ nhận thông báo trong app</Text>
      </View>
    </KeyboardAvoidingView>
  );
}

function Pin({ no, x, y, color, w, h, dashed }: { no: number; x: number; y: number; color: string; w: number; h: number; dashed?: boolean }) {
  if (!w) return null;
  return (
    <View pointerEvents="none" style={[styles.pin, { left: x * w - 15, top: y * h - 34 }]}>
      <View style={[styles.pinHead, { backgroundColor: color }, dashed && { borderStyle: 'dashed' }]}>
        <Text style={styles.pinText}>{no}</Text>
      </View>
      <View style={[styles.pinTail, { borderTopColor: color }]} />
    </View>
  );
}

function Avatar({ name, role, size = 36 }: { name: string; role: string | null; size?: number }) {
  const t = ROLE_TINT[role ?? ''] ?? { fg: colors.textMuted, bg: '#F3F4F6' };
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.fg, fontWeight: '800', fontSize: size * 0.36 }}>{initials(name)}</Text>
    </View>
  );
}

/** Nội dung bình luận, tô xanh các @tên. */
function Body({ text, names }: { text: string; names: string[] }) {
  const esc = [...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = esc.length ? text.split(new RegExp(`(@(?:${esc.join('|')}))`, 'g')) : [text];
  return (
    <Text style={styles.cBody}>
      {parts.map((p, i) =>
        p.startsWith('@') ? (
          <Text key={i} style={{ color: '#2563EB', fontWeight: '700' }}>
            {p}
          </Text>
        ) : (
          p
        ),
      )}
    </Text>
  );
}

function CommentBlock({ c, small, names }: { c: PhotoComment; small?: boolean; names: string[] }) {
  const tint = ROLE_TINT[c.author.role ?? ''];
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Avatar name={c.author.name} role={c.author.role} size={small ? 30 : 36} />
      <View style={{ flex: 1 }}>
        <View style={styles.cHead}>
          <Text style={styles.cName} numberOfLines={1}>
            {c.author.name}
          </Text>
          {!!c.author.role && !small && (
            <View style={[styles.cRole, tint && { backgroundColor: tint.bg }]}>
              <Text style={[styles.cRoleText, tint && { color: tint.fg }]}>{roleLabel[c.author.role]}</Text>
            </View>
          )}
          <Text style={styles.cTime}>{hhmm(c.createdAt)}</Text>
        </View>
        <View style={styles.bubble}>
          {c.pinNo != null ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <View style={[styles.pinDot, { backgroundColor: pinColor(c.pinNo, !!c.fixEvidence) }]}>
                <Text style={styles.pinDotText}>{c.pinNo}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Body text={c.body} names={names} />
              </View>
            </View>
          ) : (
            <Body text={c.body} names={names} />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: DARK, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 12 },
  hTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  hSub: { color: '#C7CDC9', fontSize: 12, marginTop: 2 },
  hBtn: { borderWidth: 1, borderColor: '#4B5563', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  hBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  photoBox: { width: '100%', aspectRatio: 4 / 3, backgroundColor: '#8F9A93', overflow: 'hidden' },
  playBig: { position: 'absolute', top: '50%', left: '50%', marginLeft: -28, marginTop: -28, width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  pin: { position: 'absolute', width: 30, alignItems: 'center' },
  pinHead: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pinTail: { width: 0, height: 0, borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 7, borderLeftColor: 'transparent', borderRightColor: 'transparent', marginTop: -2 },
  pinText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  pinHint: { position: 'absolute', top: 10, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pinHintText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  nav: { position: 'absolute', top: '50%', marginTop: -18, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  caption: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: 'rgba(0,0,0,0.35)' },
  captionText: { color: '#fff', fontSize: 12 },

  section: { paddingHorizontal: 16, paddingTop: 16 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: '#4B5563', letterSpacing: 0.3 },
  fixCount: { color: '#C2410C', fontWeight: '700', letterSpacing: 0 },
  tagRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  tagLabel: { width: 64, fontSize: 13, color: colors.textMuted },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '100%' },
  chipGreen: { backgroundColor: colors.primaryLight },
  chipGrey: { backgroundColor: '#EEF0F3' },
  chipBlue: { backgroundColor: '#EFF6FF' },
  chipText: { fontSize: 13, fontWeight: '700' },
  locEdit: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.primary, paddingVertical: 2 },
  locInput: { minWidth: 110, fontSize: 13, color: colors.text, paddingVertical: 4 },
  revBtn: { minWidth: 72, alignItems: 'center', borderRadius: 999, borderWidth: 1.5, borderColor: '#D1D5DB', backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 7 },
  revText: { fontSize: 13, fontWeight: '800', color: colors.text },
  note: { fontSize: 12, color: colors.textMuted, marginTop: 8 },

  cHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cName: { fontSize: 14, fontWeight: '800', color: colors.text, flexShrink: 1 },
  cRole: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1, backgroundColor: '#F3F4F6' },
  cRoleText: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  cTime: { fontSize: 12, color: colors.textMuted },
  bubble: { marginTop: 4, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 10 },
  cBody: { fontSize: 14, color: colors.text, lineHeight: 20 },
  pinDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: -1 },
  pinDotText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  replyLink: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  fixWait: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#86EFAC', backgroundColor: '#F0FDF4', borderRadius: 10, padding: 8 },
  fixThumbEmpty: { width: 40, height: 40, borderRadius: 8, backgroundColor: '#D1D5DB', alignItems: 'center', justifyContent: 'center' },
  fixWaitText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.primary },
  fixDone: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, borderWidth: 1, borderColor: '#86EFAC', backgroundColor: '#F0FDF4', borderRadius: 10, padding: 8 },
  fixThumb: { width: 40, height: 40, borderRadius: 8 },
  fixDoneTitle: { fontSize: 13, fontWeight: '800', color: colors.primary },
  fixDoneSub: { fontSize: 11, color: colors.textMuted },

  inputBar: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 12, paddingTop: 8 },
  suggest: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginBottom: 8, backgroundColor: '#fff' },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  suggestName: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.text },
  suggestRole: { fontSize: 12, color: colors.textMuted },
  context: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F3F4F6', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 8 },
  contextText: { flex: 1, fontSize: 12, color: colors.text, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  pinBtn: { width: 46, height: 46, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 46, maxHeight: 110, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, fontSize: 14, color: colors.text },
  sendBtn: { width: 46, height: 46, borderRadius: 12, backgroundColor: '#15803D', alignItems: 'center', justifyContent: 'center' },
  footNote: { textAlign: 'center', fontSize: 11, color: colors.textMuted, marginTop: 6 },
});
