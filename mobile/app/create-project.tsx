import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '@/api/client';
import { DateField } from '@/components/DateField';
import { Feather } from '@/components/Feather';
import { connectDriveFlow, listDriveAccounts, showDriveUploadError } from '@/googleDrive';
import { useAuth } from '@/store/auth';
import { useProjectDraft, type ExtraStep } from '@/store/projectDraft';
import { colors, HIT_SLOP } from '@/theme';
import type { ContractType, Project, ProjectRole, TemplatePhase } from '@/types';

/**
 * Wizard tạo dự án (giám đốc chốt 2026-12): Thông tin dự án → Tùy chỉnh hạng mục (kèm mời thầu &
 * giám sát) → tạo dự án, kế hoạch tự chốt luôn và vào thẳng tab Báo cáo. Bỏ màn "Chọn bước thi công"
 * (trùng với Tùy chỉnh) và bước duyệt kế hoạch lần 2. Dữ liệu đang điền giữ trong useProjectDraft.
 */

const BUILDING_TYPES = ['Nhà phố', 'Biệt thự', 'Nhà cấp 4', 'Khác'];

/// Hạng mục thường KHÔNG áp dụng theo loại nhà — bỏ sẵn, người dùng khôi phục được ở Tùy chỉnh.
const SKIP_BY_BUILDING: Record<string, string[]> = {
  'Nhà phố': ['B-29'],
  'Biệt thự': [],
  'Nhà cấp 4': ['B-04', 'B-08', 'B-29'],
  Khác: [],
};

const CONTRACTS: { value: ContractType; label: string; hint: string }[] = [
  { value: 'TRON_GOI_A_Z', label: 'Trọn gói', hint: 'Thầu lo cả vật tư và nhân công' },
  {
    value: 'THO_VA_NHAN_CONG_HOAN_THIEN',
    label: 'Phần thô + nhân công hoàn thiện thô',
    hint: 'Thầu lo phần thô, chủ nhà mua vật tư hoàn thiện',
  },
  { value: 'HOAN_THIEN', label: 'Hoàn thiện', hint: 'Kết cấu đã xong — chỉ thi công phần hoàn thiện' },
  { value: 'NHAN_CONG', label: 'Khoán nhân công', hint: 'Chủ nhà tự mua vật tư — chủ nhà thấy giá vật tư' },
  { value: 'CAI_TAO', label: 'Nhà cải tạo', hint: 'Sửa/hoàn thiện lại nhà có sẵn — có tháo dỡ' },
  { value: 'CHUNG_CU', label: 'Căn hộ chung cư', hint: 'Chỉ hoàn thiện nội thất, kết cấu toà nhà có sẵn' },
];

type Step = 'info' | 'custom';
const TITLES: Record<Step, string> = { info: 'Tạo dự án', custom: 'Tùy chỉnh hạng mục' };

const INVITE_ROLES: Record<'OWNER' | 'MAIN_CONTRACTOR', { role: ProjectRole; label: string }[]> = {
  OWNER: [
    { role: 'MAIN_CONTRACTOR', label: 'Nhà thầu' },
    { role: 'SUPERVISOR', label: 'Giám sát' },
  ],
  MAIN_CONTRACTOR: [
    { role: 'OWNER', label: 'Chủ nhà' },
    { role: 'SUPERVISOR', label: 'Giám sát' },
  ],
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd');

export default function CreateProject() {
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>('info');
  const user = useAuth((s) => s.user);
  const d = useProjectDraft();
  const setD = d.set;
  const { data: myProjects } = useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects') });
  const creatorRole: 'OWNER' | 'MAIN_CONTRACTOR' =
    user?.signupRole ??
    ((myProjects ?? []).some((p) => p.members.some((m) => m.userId === user?.id && m.role === 'MAIN_CONTRACTOR'))
      ? 'MAIN_CONTRACTOR'
      : 'OWNER');

  const [driveAccountId, setDriveAccountId] = useState<string | null>(null);
  const [connectingDrive, setConnectingDrive] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  useLayoutEffect(() => {
    navigation.setOptions({ title: TITLES[step] });
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [navigation, step]);

  const { data: templatePhases, isLoading: loadingTemplate } = useQuery({
    queryKey: ['template-phases', d.contract],
    queryFn: () => api<TemplatePhase[]>(`/templates/default/phases?contractType=${d.contract}`),
  });
  const { data: driveAccounts, refetch: refetchDrive } = useQuery({
    queryKey: ['drive-accounts'],
    queryFn: listDriveAccounts,
  });

  useEffect(() => {
    if (!driveAccounts) return;
    if (!driveAccounts.some((a) => a.id === driveAccountId)) setDriveAccountId(driveAccounts[0]?.id ?? null);
  }, [driveAccounts, driveAccountId]);

  // Đổi hợp đồng/loại nhà thì áp lại mẫu bỏ chọn sẵn; quay lại cùng tổ hợp thì giữ chỉnh tay.
  useEffect(() => {
    if (!templatePhases) return;
    const key = `${d.contract}|${d.buildingType}`;
    if (d.appliedTemplate === key) return;
    const codes = new Set(templatePhases.map((p) => p.code));
    setD({
      appliedTemplate: key,
      excluded: (SKIP_BY_BUILDING[d.buildingType] ?? []).filter((c) => codes.has(c)),
      excludedSteps: [],
      extraSteps: [],
    });
  }, [d.contract, d.buildingType, d.appliedTemplate, templatePhases, setD]);

  const phases = useMemo(() => (templatePhases ?? []).slice().sort((a, b) => a.order - b.order), [templatePhases]);

  const startDate = d.startDate ? new Date(d.startDate) : null;
  const endDate = d.endDate ? new Date(d.endDate) : null;

  const createProject = useMutation({
    mutationFn: async () => {
      const project = await api<Project>('/projects', {
        method: 'POST',
        body: {
          name: d.name.trim(),
          address: d.address.trim(),
          floors: d.floors.trim(),
          buildingType: d.buildingType,
          expectedStartDate: d.startDate ?? undefined,
          expectedEndDate: d.endDate ?? undefined,
          driveAccountId,
          creatorRole,
          contractType: d.contract,
          excludePhaseCodes: d.excluded,
          excludeSteps: d.excludedSteps.map((k) => {
            const [phaseCode, order] = k.split('#');
            return { phaseCode, order: Number(order) };
          }),
          extraSteps: d.extraSteps,
          customPhases: d.customPhases,
        },
      });
      const failed: string[] = [];
      for (const inv of d.invitees) {
        const isEmail = inv.contact.includes('@');
        try {
          await api(`/projects/${project.id}/members`, {
            method: 'POST',
            body: {
              ...(isEmail ? { email: inv.contact } : { phone: inv.contact.replace(/\s/g, '') }),
              ...(inv.name.trim() ? { name: inv.name.trim() } : {}),
              role: inv.role,
            },
          });
        } catch {
          failed.push(inv.contact);
        }
      }
      return { project, failed };
    },
    onSuccess: ({ project, failed }) => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      useProjectDraft.getState().reset();
      router.replace(`/project/${project.id}/reports`);
      if (failed.length) {
        Alert.alert('Chưa gửi được lời mời', `Không mời được: ${failed.join(', ')}. Bạn mời lại ở tab Thành viên.`);
      }
    },
    onError: (e) => showDriveUploadError((e as Error).message, true, () => refetchDrive()),
  });

  const connectDrive = async () => {
    setConnectingDrive(true);
    try {
      await connectDriveFlow();
      const res = await refetchDrive();
      const latest = res.data?.[res.data.length - 1];
      if (latest) setDriveAccountId(latest.id);
    } catch (e) {
      Alert.alert('Kết nối Google Drive thất bại', (e as Error).message);
    } finally {
      setConnectingDrive(false);
    }
  };

  const next = () => {
    if (!d.name.trim() || !d.address.trim() || !d.floors.trim()) {
      Alert.alert('Thiếu thông tin', 'Cần nhập Tên dự án, Địa chỉ và Số tầng.');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      Alert.alert('Ngày không hợp lệ', 'Ngày hoàn thành phải sau ngày bắt đầu.');
      return;
    }
    if (!driveAccountId) {
      Alert.alert('Cần Google Drive', 'Kết nối Google Drive để lưu ảnh, video, báo cáo của dự án.');
      return;
    }
    setStep('custom');
  };

  const back = () => (step === 'info' ? router.back() : setStep('info'));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {step === 'info' ? (
          <>
            <Text style={styles.heading}>Thông tin dự án</Text>
            <Label text="Tên dự án" required />
            <TextInput
              style={styles.input}
              placeholder="Nhập tên dự án"
              placeholderTextColor={colors.locked}
              value={d.name}
              onChangeText={(name) => setD({ name })}
            />
            <Label text="Địa chỉ" required />
            <TextInput
              style={styles.input}
              placeholder="Nhập địa chỉ công trình"
              placeholderTextColor={colors.locked}
              value={d.address}
              onChangeText={(address) => setD({ address })}
            />
            <Label text="Số tầng" required />
            <TextInput
              style={styles.input}
              placeholder="Nhập số tầng"
              placeholderTextColor={colors.locked}
              value={d.floors}
              onChangeText={(floors) => setD({ floors })}
            />
            <Label text="Loại công trình" />
            <View style={styles.chipRow}>
              {BUILDING_TYPES.map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.chip, d.buildingType === t && styles.chipActive]}
                  onPress={() => setD({ buildingType: t })}
                >
                  <Text style={[styles.chipText, d.buildingType === t && styles.chipTextActive]}>{t}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Label text="Hình thức hợp đồng" />
            <View style={{ gap: 8, marginBottom: 14 }}>
              {CONTRACTS.map((c) => (
                <TouchableOpacity
                  key={c.value}
                  style={[styles.contractCard, d.contract === c.value && styles.contractCardOn]}
                  onPress={() => setD({ contract: c.value })}
                >
                  <Text style={[styles.phaseName, d.contract === c.value && { color: colors.primary }]}>{c.label}</Text>
                  <Text style={styles.phaseSub}>{c.hint}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Label text="Ngày dự kiến bắt đầu" />
            <DateField
              value={startDate}
              onChange={(v) => setD({ startDate: v.toISOString() })}
              placeholder="Chọn ngày bắt đầu"
            />
            <Label text="Ngày dự kiến hoàn thành" />
            <DateField
              value={endDate}
              onChange={(v) => setD({ endDate: v.toISOString() })}
              placeholder="Chọn ngày hoàn thành"
              minimumDate={startDate ?? undefined}
            />

            <Label text="Lưu trữ ảnh, video" required />
            {driveAccountId ? (
              <View style={styles.driveOk}>
                <Feather name="check-circle" size={16} color={colors.primary} />
                <Text style={styles.driveOkText}>
                  Đã kết nối Google Drive
                  {driveAccounts?.find((a) => a.id === driveAccountId)?.email
                    ? ` · ${driveAccounts.find((a) => a.id === driveAccountId)!.email}`
                    : ''}
                </Text>
              </View>
            ) : (
              <>
                <Text style={styles.hintBox}>
                  Ảnh, video, hóa đơn của dự án lưu vào Google Drive của tài khoản bạn kết nối (miễn phí 15GB).
                </Text>
                <TouchableOpacity style={styles.driveBtn} disabled={connectingDrive} onPress={connectDrive}>
                  {connectingDrive ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <Text style={styles.driveBtnText}>📁 Kết nối Google Drive</Text>
                  )}
                </TouchableOpacity>
              </>
            )}

            <PrimaryButton label="Tiếp tục →" onPress={next} />
            <View style={styles.warnBox}>
              <Text style={styles.warnText}>⚠️ Chủ nhà: tối đa 1 dự án. Nhà thầu: theo gói đã mua.</Text>
            </View>
          </>
        ) : (
          <CustomizeStep
            phases={phases}
            loading={loadingTemplate}
            creatorRole={creatorRole}
            submitting={createProject.isPending}
            onSubmit={() => createProject.mutate()}
          />
        )}

        <TouchableOpacity onPress={back} hitSlop={HIT_SLOP}>
          <Text style={styles.backText}>{step === 'info' ? 'Huỷ' : '← Quay lại thông tin dự án'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Màn Tùy chỉnh hạng mục: tìm bước, thu gọn/mở từng hạng mục, thêm hạng mục chính & bước nhỏ,
 * xoá bước/hạng mục không làm, mời thầu & giám sát. */
function CustomizeStep({
  phases,
  loading,
  creatorRole,
  submitting,
  onSubmit,
}: {
  phases: TemplatePhase[];
  loading: boolean;
  creatorRole: 'OWNER' | 'MAIN_CONTRACTOR';
  submitting: boolean;
  onSubmit: () => void;
}) {
  const d = useProjectDraft();
  const setD = d.set;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string[]>([]);
  const [showAddPhase, setShowAddPhase] = useState(false);

  const query = norm(q.trim());
  const active = phases.filter((p) => !d.excluded.includes(p.code));
  const removed = phases.filter((p) => d.excluded.includes(p.code));
  const visible = query
    ? active.filter(
        (p) =>
          norm(`${p.code} ${p.name}`).includes(query) ||
          p.steps.some((s) => norm(s.name).includes(query)) ||
          d.extraSteps.some((x) => x.phaseCode === p.code && norm(x.name).includes(query)),
      )
    : active;
  const allOpen = visible.length > 0 && visible.every((p) => open.includes(p.code));
  const isOpen = (code: string) => open.includes(code) || !!query;
  const toggle = (code: string) => setOpen((o) => (o.includes(code) ? o.filter((c) => c !== code) : [...o, code]));

  return (
    <>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          Quý khách có thể thêm hoặc bớt các hạng mục trong Hợp Đồng. Hãy cùng đơn vị thi công làm kỹ các bước này
          để đảm bảo chuẩn trong việc báo cáo.
        </Text>
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Feather name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm bước, vd: tô trát"
            placeholderTextColor={colors.locked}
            value={q}
            onChangeText={setQ}
          />
          {!!q && (
            <TouchableOpacity onPress={() => setQ('')} hitSlop={HIT_SLOP}>
              <Feather name="x" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity style={styles.darkBtn} onPress={() => setShowAddPhase((v) => !v)}>
          <Text style={styles.darkBtnText}>{showAddPhase ? 'Đóng' : '+ Hạng mục chính'}</Text>
        </TouchableOpacity>
      </View>

      {showAddPhase && <AddPhaseForm onDone={() => setShowAddPhase(false)} />}

      {d.customPhases.map((p, i) => (
        <View key={`c${i}`} style={[styles.card, styles.newCard]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>{p.name}</Text>
            <Text style={[styles.badge, styles.badgeAmber]}>MỚI</Text>
            <TouchableOpacity
              hitSlop={HIT_SLOP}
              onPress={() => setD((s) => ({ customPhases: s.customPhases.filter((_, j) => j !== i) }))}
            >
              <Feather name="trash-2" size={16} color={colors.danger} />
            </TouchableOpacity>
          </View>
          <Text style={styles.phaseSub}>
            Hạng mục chính thêm · {p.steps.length} bước nhỏ · dự kiến {p.plannedDurationDays} ngày
          </Text>
          {p.steps.map((s, j) => (
            <Text key={j} style={styles.newStep}>
              {j + 1}. {s.name}
            </Text>
          ))}
        </View>
      ))}

      <View style={styles.listHead}>
        <Text style={styles.listCount}>
          {active.length} hạng mục{query ? ` · ${visible.length} khớp` : ''}
        </Text>
        {!query && visible.length > 0 && (
          <TouchableOpacity onPress={() => setOpen(allOpen ? [] : visible.map((p) => p.code))} hitSlop={HIT_SLOP}>
            <Text style={styles.linkText}>{allOpen ? 'Thu gọn tất cả' : 'Mở tất cả'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading && <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />}
      {!loading && visible.length === 0 && (
        <Text style={[styles.phaseSub, { textAlign: 'center', marginVertical: 16 }]}>Không có bước nào khớp “{q}”.</Text>
      )}

      {visible.map((p) => (
        <PhaseCard key={p.code} phase={p} open={isOpen(p.code)} onToggle={() => toggle(p.code)} query={query} />
      ))}

      {removed.length > 0 && (
        <View style={styles.removedBox}>
          <Text style={styles.removedTitle}>Đã bỏ {removed.length} hạng mục</Text>
          {removed.map((p) => (
            <View key={p.code} style={styles.removedRow}>
              <Text style={[styles.phaseSub, { flex: 1, marginTop: 0 }]}>
                {p.code} · {p.name}
              </Text>
              <TouchableOpacity
                hitSlop={HIT_SLOP}
                onPress={() => setD((s) => ({ excluded: s.excluded.filter((c) => c !== p.code) }))}
              >
                <Text style={styles.linkText}>Khôi phục</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <InviteSection creatorRole={creatorRole} />

      <PrimaryButton label="Tạo dự án & bắt đầu báo cáo" onPress={onSubmit} loading={submitting} />
      <Text style={styles.footNote}>Tạo xong là chốt kế hoạch, vào thẳng phần báo cáo theo ngày.</Text>
    </>
  );
}

function PhaseCard({
  phase: p,
  open,
  onToggle,
  query,
}: {
  phase: TemplatePhase;
  open: boolean;
  onToggle: () => void;
  query: string;
}) {
  const d = useProjectDraft();
  const setD = d.set;
  const steps = p.steps.filter((s) => !d.excludedSteps.includes(`${p.code}#${s.order}`));
  const extras = d.extraSteps.filter((x) => x.phaseCode === p.code);
  const total = steps.length + extras.length;

  const removePhase = () => {
    const doIt = () => setD((s) => ({ excluded: [...s.excluded, p.code] }));
    if (Platform.OS === 'web') return doIt();
    Alert.alert('Bỏ hạng mục?', `${p.code} · ${p.name}`, [
      { text: 'Huỷ', style: 'cancel' },
      { text: 'Bỏ', style: 'destructive', onPress: doIt },
    ]);
  };
  const hit = (name: string) => !!query && norm(name).includes(query);

  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.cardHeader} onPress={onToggle} activeOpacity={0.7}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>
            {p.code} · {p.name}
          </Text>
          <Text style={styles.phaseSub}>
            Dự kiến {p.defaultDurationDays} ngày · {total} bước nhỏ
          </Text>
        </View>
        <TouchableOpacity onPress={removePhase} hitSlop={HIT_SLOP} style={styles.trashBtn}>
          <Feather name="trash-2" size={15} color={colors.danger} />
        </TouchableOpacity>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </TouchableOpacity>
      {open && (
        <View style={{ marginTop: 6 }}>
          {steps.map((s, i) => (
            <View key={s.order} style={styles.subStep}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.subStepName, hit(s.name) && styles.hit]}>
                  {i + 1}. {s.name}
                  {s.mandatory && <Text style={{ color: colors.danger }}> * bắt buộc</Text>}
                </Text>
                <Text style={styles.subStepHint}>
                  Tối thiểu {s.minPhotos} ảnh{s.requiresVideo ? ' · có quay video' : ''}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.delBtn}
                hitSlop={HIT_SLOP}
                onPress={() => setD((st) => ({ excludedSteps: [...st.excludedSteps, `${p.code}#${s.order}`] }))}
              >
                <Feather name="trash-2" size={12} color={colors.danger} />
                <Text style={styles.delText}>Xóa</Text>
              </TouchableOpacity>
            </View>
          ))}
          {extras.map((x, i) => (
            <View key={`x${i}`} style={[styles.subStep, styles.subStepCustom]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.subStepName, hit(x.name) && styles.hit]}>
                  {steps.length + i + 1}. {x.name}
                  {x.mandatory && <Text style={{ color: colors.danger }}> * bắt buộc</Text>}
                </Text>
                <Text style={styles.subStepHint}>
                  Tối thiểu {x.minPhotos} ảnh{x.requiresVideo ? ' · có quay video' : ''} · bước thêm
                </Text>
              </View>
              <TouchableOpacity
                style={styles.delBtn}
                hitSlop={HIT_SLOP}
                onPress={() => setD((st) => ({ extraSteps: st.extraSteps.filter((y) => y !== x) }))}
              >
                <Feather name="trash-2" size={12} color={colors.danger} />
                <Text style={styles.delText}>Xóa</Text>
              </TouchableOpacity>
            </View>
          ))}
          {p.steps.length > steps.length && (
            <TouchableOpacity
              hitSlop={HIT_SLOP}
              onPress={() =>
                setD((st) => ({ excludedSteps: st.excludedSteps.filter((k) => !k.startsWith(`${p.code}#`)) }))
              }
            >
              <Text style={[styles.linkText, { marginTop: 8 }]}>
                Khôi phục {p.steps.length - steps.length} bước đã xóa
              </Text>
            </TouchableOpacity>
          )}
          <AddStepForm phaseCode={p.code} />
        </View>
      )}
    </View>
  );
}

function StepOptions({
  minPhotos,
  setMinPhotos,
  video,
  setVideo,
  mandatory,
  setMandatory,
}: {
  minPhotos: number;
  setMinPhotos: (n: number) => void;
  video: boolean;
  setVideo: (v: boolean) => void;
  mandatory: boolean;
  setMandatory: (v: boolean) => void;
}) {
  return (
    <>
      <View style={styles.optRow}>
        <Text style={styles.optLabel}>Số ảnh tối thiểu</Text>
        <View style={styles.stepper}>
          <TouchableOpacity hitSlop={HIT_SLOP} onPress={() => setMinPhotos(Math.max(1, minPhotos - 1))}>
            <Feather name="minus" size={16} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.stepperVal}>{minPhotos}</Text>
          <TouchableOpacity hitSlop={HIT_SLOP} onPress={() => setMinPhotos(Math.min(10, minPhotos + 1))}>
            <Feather name="plus" size={16} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.optRow}>
        <Text style={styles.optLabel}>Bắt buộc quay video</Text>
        <Switch value={video} onValueChange={setVideo} trackColor={{ true: colors.primary }} />
      </View>
      <View style={styles.optRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.optLabel}>Bước bắt buộc</Text>
          <Text style={styles.subStepHint}>Không bỏ qua được lúc thi công</Text>
        </View>
        <Switch value={mandatory} onValueChange={setMandatory} trackColor={{ true: colors.primary }} />
      </View>
    </>
  );
}

function AddStepForm({ phaseCode }: { phaseCode: string }) {
  const setD = useProjectDraft((s) => s.set);
  const [name, setName] = useState('');
  const [minPhotos, setMinPhotos] = useState(2);
  const [video, setVideo] = useState(false);
  const [mandatory, setMandatory] = useState(false);
  const add = () => {
    if (!name.trim()) return;
    const x: ExtraStep = { phaseCode, name: name.trim(), minPhotos, requiresVideo: video, mandatory };
    setD((s) => ({ extraSteps: [...s.extraSteps, x] }));
    setName('');
    setVideo(false);
    setMandatory(false);
  };
  return (
    <View style={styles.addBox}>
      <Text style={styles.addTitle}>Thêm bước nhỏ cho hạng mục này</Text>
      <TextInput
        style={styles.input}
        placeholder="Tên bước (VD: Chụp hiện trạng vỉa hè)"
        placeholderTextColor={colors.locked}
        value={name}
        onChangeText={setName}
      />
      <StepOptions
        minPhotos={minPhotos}
        setMinPhotos={setMinPhotos}
        video={video}
        setVideo={setVideo}
        mandatory={mandatory}
        setMandatory={setMandatory}
      />
      <TouchableOpacity style={[styles.outlineBtn, !name.trim() && { opacity: 0.5 }]} disabled={!name.trim()} onPress={add}>
        <Text style={styles.outlineBtnText}>+ Thêm bước</Text>
      </TouchableOpacity>
    </View>
  );
}

function AddPhaseForm({ onDone }: { onDone: () => void }) {
  const setD = useProjectDraft((s) => s.set);
  const [name, setName] = useState('');
  const [days, setDays] = useState('3');
  const [steps, setSteps] = useState('');
  const [minPhotos, setMinPhotos] = useState(2);
  const [video, setVideo] = useState(false);
  const [mandatory, setMandatory] = useState(true);
  const save = () => {
    const list = steps
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name.trim() || list.length === 0) {
      Alert.alert('Thiếu thông tin', 'Cần tên hạng mục và ít nhất 1 bước nhỏ (mỗi dòng 1 bước).');
      return;
    }
    setD((s) => ({
      customPhases: [
        ...s.customPhases,
        {
          name: name.trim(),
          plannedDurationDays: Math.max(1, parseInt(days, 10) || 1),
          steps: list.map((n) => ({ name: n, minPhotos, requiresVideo: video, mandatory })),
        },
      ],
    }));
    onDone();
  };
  return (
    <View style={[styles.card, styles.newCard]}>
      <Text style={styles.addTitle}>Thêm hạng mục chính</Text>
      <TextInput
        style={styles.input}
        placeholder="Tên hạng mục (VD: Ốp gạch trang trí bếp)"
        placeholderTextColor={colors.locked}
        value={name}
        onChangeText={setName}
      />
      <View style={styles.optRow}>
        <Text style={styles.optLabel}>Dự kiến (ngày)</Text>
        <TextInput
          style={[styles.input, styles.daysInput]}
          keyboardType="number-pad"
          value={days}
          onChangeText={setDays}
        />
      </View>
      <TextInput
        style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
        placeholder={'Các bước nhỏ, mỗi dòng 1 bước'}
        placeholderTextColor={colors.locked}
        multiline
        value={steps}
        onChangeText={setSteps}
      />
      <StepOptions
        minPhotos={minPhotos}
        setMinPhotos={setMinPhotos}
        video={video}
        setVideo={setVideo}
        mandatory={mandatory}
        setMandatory={setMandatory}
      />
      <PrimaryButton label="Lưu hạng mục" onPress={save} />
    </View>
  );
}

function InviteSection({ creatorRole }: { creatorRole: 'OWNER' | 'MAIN_CONTRACTOR' }) {
  const d = useProjectDraft();
  const setD = d.set;
  const roles = INVITE_ROLES[creatorRole];
  const [role, setRole] = useState<ProjectRole>(roles[0].role);
  const [contact, setContact] = useState('');
  const [name, setName] = useState('');
  const c = contact.trim();
  const valid = c.includes('@') ? /^\S+@\S+\.\S+$/.test(c) : /^(0|\+84)\d{9,10}$/.test(c.replace(/\s/g, ''));
  const labelOf = (r: ProjectRole) => roles.find((x) => x.role === r)?.label ?? r;
  const add = () => {
    if (!valid) return;
    if (d.invitees.some((i) => i.contact === c)) return;
    setD((s) => ({ invitees: [...s.invitees, { contact: c, name: name.trim(), role }] }));
    setContact('');
    setName('');
  };
  return (
    <View style={[styles.card, { marginTop: 8 }]}>
      <Text style={styles.addTitle}>Mời {roles.map((r) => r.label.toLowerCase()).join(' & ')}</Text>
      <Text style={[styles.subStepHint, { marginBottom: 10 }]}>
        Cùng xem và thống nhất các hạng mục. Lời mời được gửi khi tạo dự án — có thể mời thêm sau ở tab Thành viên.
      </Text>
      <View style={styles.chipRow}>
        {roles.map((r) => (
          <TouchableOpacity
            key={r.role}
            style={[styles.chip, role === r.role && styles.chipActive]}
            onPress={() => setRole(r.role)}
          >
            <Text style={[styles.chipText, role === r.role && styles.chipTextActive]}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TextInput
        style={styles.input}
        placeholder="Email hoặc số điện thoại"
        placeholderTextColor={colors.locked}
        autoCapitalize="none"
        keyboardType="email-address"
        value={contact}
        onChangeText={setContact}
      />
      <TextInput
        style={styles.input}
        placeholder="Tên (tuỳ chọn)"
        placeholderTextColor={colors.locked}
        value={name}
        onChangeText={setName}
      />
      <TouchableOpacity style={[styles.outlineBtn, !valid && { opacity: 0.5 }]} disabled={!valid} onPress={add}>
        <Text style={styles.outlineBtnText}>+ Thêm {labelOf(role).toLowerCase()}</Text>
      </TouchableOpacity>
      {d.invitees.map((inv) => (
        <View key={inv.contact} style={styles.inviteRow}>
          <Text style={[styles.badge, styles.badgeGreen]}>{labelOf(inv.role)}</Text>
          <Text style={[styles.subStepName, { flex: 1 }]} numberOfLines={1}>
            {inv.name ? `${inv.name} · ` : ''}
            {inv.contact}
          </Text>
          <TouchableOpacity
            hitSlop={HIT_SLOP}
            onPress={() => setD((s) => ({ invitees: s.invitees.filter((x) => x !== inv) }))}
          >
            <Feather name="x" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}

function Label({ text, required }: { text: string; required?: boolean }) {
  return (
    <Text style={styles.label}>
      {text}
      {required && <Text style={{ color: colors.danger }}> *</Text>}
    </Text>
  );
}

function PrimaryButton({ label, onPress, loading }: { label: string; onPress: () => void; loading?: boolean }) {
  return (
    <TouchableOpacity style={[styles.primaryBtn, loading && { opacity: 0.6 }]} disabled={loading} onPress={onPress}>
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>{label}</Text>}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  heading: { fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 6 },
  input: {
    borderWidth: 1.5,
    borderColor: '#E5E5E5',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
    marginBottom: 12,
    backgroundColor: '#fff',
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    borderWidth: 1.5,
    borderColor: '#E5E5E5',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#fff',
  },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  chipText: { fontSize: 13, color: colors.text, fontWeight: '600' },
  chipTextActive: { color: colors.primary },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginTop: 12,
    minHeight: 50,
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  outlineBtn: {
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 10,
    padding: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  outlineBtnText: { color: colors.primary, fontWeight: '700' },
  warnBox: { backgroundColor: '#FFFBEB', borderRadius: 10, padding: 12, marginTop: 14 },
  warnText: { fontSize: 12, color: '#92400E' },
  driveBtn: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
    marginBottom: 6,
    backgroundColor: '#fff',
  },
  driveBtnText: { color: colors.primary, fontWeight: '700' },
  driveOk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryLight,
    borderRadius: 10,
    padding: 12,
    marginBottom: 6,
  },
  driveOkText: { fontSize: 13, color: colors.primary, fontWeight: '600', flex: 1 },
  hintBox: { fontSize: 12, color: colors.textMuted, backgroundColor: '#fff', borderRadius: 10, padding: 10, marginBottom: 6 },
  contractCard: { borderWidth: 1.5, borderColor: '#E5E5E5', borderRadius: 10, padding: 12, backgroundColor: '#fff' },
  contractCardOn: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  phaseName: { fontSize: 14, fontWeight: '700', color: colors.text },
  phaseSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  banner: { backgroundColor: colors.primary, borderRadius: 14, padding: 14, marginBottom: 12 },
  bannerText: { color: '#fff', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#E5E5E5',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 46,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.text, paddingVertical: 10 },
  darkBtn: { backgroundColor: '#14532D', borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  darkBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  listCount: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  linkText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  badge: {
    fontSize: 10,
    fontWeight: '700',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  badgeGreen: { color: colors.primary, backgroundColor: colors.primaryLight },
  badgeAmber: { color: '#B45309', backgroundColor: '#FEF3C7' },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#fff',
  },
  newCard: { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' },
  newStep: { fontSize: 13, color: colors.text, marginTop: 6 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.text, flex: 1 },
  trashBtn: { backgroundColor: '#FEF2F2', borderRadius: 8, padding: 7 },
  subStep: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  subStepCustom: { backgroundColor: '#FFFBEB', borderRadius: 8, paddingHorizontal: 8 },
  subStepName: { fontSize: 13, color: colors.text, fontWeight: '600' },
  subStepHint: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  hit: { backgroundColor: '#FEF08A' },
  delBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  delText: { fontSize: 12, color: colors.danger, fontWeight: '700' },
  addBox: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  addTitle: { fontSize: 14, fontWeight: '800', color: colors.primary, marginBottom: 10 },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 10 },
  optLabel: { fontSize: 13, color: colors.text, fontWeight: '600' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1.5,
    borderColor: '#E5E5E5',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  stepperVal: { fontSize: 15, fontWeight: '800', color: colors.text, minWidth: 18, textAlign: 'center' },
  daysInput: { width: 80, marginBottom: 0, textAlign: 'center', paddingVertical: 8 },
  removedBox: { backgroundColor: '#F3F4F6', borderRadius: 12, padding: 12, marginBottom: 10 },
  removedTitle: { fontSize: 13, fontWeight: '700', color: colors.textMuted, marginBottom: 6 },
  removedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    marginTop: 8,
  },
  footNote: { textAlign: 'center', fontSize: 12, color: colors.textMuted, marginTop: 8 },
  backText: { textAlign: 'center', color: colors.textMuted, marginTop: 18, fontSize: 13 },
});
