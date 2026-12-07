/**
 * Ảnh báo cáo demo cho tab "Báo cáo" (Hằng ngày + xem ảnh có ghim) trên dự án demo Q.7.
 * Chạy SAU seed-demo.ts, chạy lại được (xoá ảnh demo cũ của dự án rồi tạo lại):
 *   npx ts-node prisma/seed-photo-demo.ts
 * Ảnh là ảnh công khai trên Wikimedia Commons (objectKey là URL đầy đủ — mobile hiện thẳng URL đó),
 * không cần Google Drive. Ảnh "Zalo" chỉ là nhãn nguồn để xem giao diện, chưa có tích hợp Zalo thật.
 */
import { EvidenceReview, EvidenceSource, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const W = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/';
const IMG = {
  plaster: [
    '8/8e/Masons_plastering_the_brick_walk.jpg/960px-Masons_plastering_the_brick_walk.jpg',
    '8/8e/Plastering_a_wall%2C_Donaghanie_-_geograph.org.uk_-_5784055.jpg/960px-Plastering_a_wall%2C_Donaghanie_-_geograph.org.uk_-_5784055.jpg',
    '7/71/Plastering_the_Wall_%282529677768%29.jpg/960px-Plastering_the_Wall_%282529677768%29.jpg',
    'e/e4/Plastering_the_Wall_with_Care.jpg/960px-Plastering_the_Wall_with_Care.jpg',
    '7/7a/Wall_Plastering_1.jpg/960px-Wall_Plastering_1.jpg',
  ],
  brick: [
    '2/22/Brick_veneer_residential_construction.jpg/960px-Brick_veneer_residential_construction.jpg',
    '4/4a/Single_Brick_wall_construction_in_Salem.jpg/960px-Single_Brick_wall_construction_in_Salem.jpg',
    'e/ee/Construction_on_brick_wall_of_Rising_Hail_barn_-_NARA_-_285677.jpg/960px-Construction_on_brick_wall_of_Rising_Hail_barn_-_NARA_-_285677.jpg',
  ],
  rebar: [
    'a/a0/Thai_House_Floor_Slab_Rebar_Mesh.JPG/960px-Thai_House_Floor_Slab_Rebar_Mesh.JPG',
    'f/ff/Mud_slab_preparation.jpg/960px-Mud_slab_preparation.jpg',
  ],
  waterproof: [
    'f/fa/Waterproof_membrane_that_will_serve_as_an_epoxy_for_the_installation_of_terrazzo_tile_flooring_for_the_future_LIRR_passenger_concourse._%2849434132893%29.jpg/960px-Waterproof_membrane_that_will_serve_as_an_epoxy_for_the_installation_of_terrazzo_tile_flooring_for_the_future_LIRR_passenger_concourse._%2849434132893%29.jpg',
    'c/cc/Tadelakt_1.jpg/960px-Tadelakt_1.jpg',
  ],
  tile: [
    'e/e4/Floor_tile_installation_in_the_back_of_house_area_of_the_LIRR_passenger_concourse._08-29-2019_%2848647691101%29.jpg/960px-Floor_tile_installation_in_the_back_of_house_area_of_the_LIRR_passenger_concourse._08-29-2019_%2848647691101%29.jpg',
    '3/3f/Wall_Tiles_%28After_Plastering%29_in_Awka.jpg/960px-Wall_Tiles_%28After_Plastering%29_in_Awka.jpg',
  ],
} as const;
type Kind = keyof typeof IMG;
const PHASE_KIND: Record<string, Kind> = { 'B-16': 'plaster', 'B-14': 'brick', 'B-07': 'rebar', 'B-17': 'waterproof', 'B-18': 'tile' };

/** Ngày (giờ VN) tính lùi từ hôm nay: 0 = hôm nay. Số ảnh mỗi ngày theo mockup (ngày 0 ảnh = nghỉ). */
const PLAN: { daysAgo: number; photos: number; clips: number; phases: string[] }[] = [
  { daysAgo: 6, photos: 9, clips: 0, phases: ['B-07', 'B-14'] },
  { daysAgo: 5, photos: 14, clips: 2, phases: ['B-16', 'B-17', 'B-14'] },
  { daysAgo: 4, photos: 12, clips: 1, phases: ['B-16', 'B-18'] },
  { daysAgo: 3, photos: 0, clips: 0, phases: [] },
  { daysAgo: 2, photos: 7, clips: 0, phases: ['B-16', 'B-17'] },
  { daysAgo: 1, photos: 5, clips: 1, phases: ['B-18'] },
  { daysAgo: 0, photos: 12, clips: 2, phases: ['B-16', 'B-17', 'B-18'] },
];

function vnTime(daysAgo: number, minutesOfDay: number) {
  const todayVn = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const start = new Date(`${todayVn}T00:00:00+07:00`).getTime() - daysAgo * 86_400_000;
  return new Date(start + minutesOfDay * 60_000);
}

async function main() {
  const project = await prisma.project.findFirst({ where: { name: { contains: 'Q.7 (DEMO)' } }, orderBy: { createdAt: 'desc' } });
  if (!project) throw new Error('Chưa có dự án demo Q.7 — chạy prisma/seed-demo.ts trước');
  const members = await prisma.projectMember.findMany({ where: { projectId: project.id }, include: { user: true } });
  const by = (role: string) => members.find((m) => m.role === role)!.user;
  const owner = by('OWNER');
  const main = by('MAIN_CONTRACTOR');
  const sub = by('SUB_CONTRACTOR');
  const sup = by('SUPERVISOR');

  // Xoá ảnh demo cũ (ảnh URL Wikimedia) + lỗi sinh từ ghim của chúng
  const old = await prisma.evidence.findMany({
    where: { step: { phase: { projectId: project.id } }, objectKey: { startsWith: 'https://thumb.wikimedia.org' } },
    select: { id: true },
  });
  await prisma.defect.deleteMany({ where: { evidenceId: { in: old.map((o) => o.id) } } });
  await prisma.evidence.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });

  const steps = await prisma.step.findMany({
    where: { phase: { projectId: project.id, code: { in: Object.keys(PHASE_KIND) } } },
    include: { phase: true },
    orderBy: { order: 'asc' },
  });
  const stepsOf = (code: string) => steps.filter((s) => s.phase.code === code);

  let n = 0;
  const created: { id: string; phase: string; daysAgo: number }[] = [];
  for (const day of PLAN) {
    const total = day.photos + day.clips;
    for (let i = 0; i < total; i++) {
      const phase = day.phases[i % day.phases.length];
      const pool = stepsOf(phase);
      const step = pool[(i + day.daysAgo) % pool.length];
      const imgs = IMG[PHASE_KIND[phase]];
      const isClip = i >= day.photos;
      const reviewCycle: (EvidenceReview | null)[] = ['PASSED', null, 'PASSED', 'NEEDS_FIX', null, 'PASSED', 'FAILED', null];
      const review = day.daysAgo === 0 ? null : reviewCycle[n % reviewCycle.length];
      const source: EvidenceSource = phase === 'B-17' || n % 5 === 2 ? 'ZALO' : 'APP';
      const at = vnTime(day.daysAgo, 7 * 60 + 15 + Math.round((i * 600) / Math.max(total, 1)));
      const e = await prisma.evidence.create({
        data: {
          stepId: step.id,
          uploaderId: i % 3 === 2 ? sub.id : main.id,
          type: isClip ? 'VIDEO' : 'PHOTO',
          objectKey: W + imgs[n % imgs.length],
          takenAt: at,
          createdAt: at,
          source,
          locationTag: phase === 'B-17' ? 'WC tầng 2' : phase === 'B-16' ? ['Phòng ngủ', 'Phòng khách', null][i % 3] : null,
          review,
          reviewedById: review ? (n % 2 ? sup.id : owner.id) : null,
          reviewedAt: review ? new Date(at.getTime() + 8 * 3600_000) : null,
        },
      });
      created.push({ id: e.id, phase, daysAgo: day.daysAgo });
      n++;
    }
  }

  // Ảnh có ghim như mockup: 1 ảnh tô trát hôm qua-kia (2 ngày trước), 2 ghim + trả lời của thầu
  const target = created.find((c) => c.phase === 'B-16' && c.daysAgo === 2)!;
  const ev = await prisma.evidence.update({
    where: { id: target.id },
    data: { review: 'NEEDS_FIX', reviewedById: owner.id, locationTag: 'Phòng ngủ', source: 'APP' },
    include: { step: { include: { phase: true } } },
  });
  const pinAt = (h: number, m: number) => vnTime(2, h * 60 + m);
  const pin1 = await prisma.comment.create({
    data: {
      stepId: ev.stepId, evidenceId: ev.id, authorId: owner.id, pinX: 0.34, pinY: 0.38, pinNo: 1, createdAt: pinAt(19, 10),
      body: `Chỗ này tô chưa phẳng, @${sub.name} kiểm lại thước 2m giúp anh.`,
    },
  });
  await prisma.comment.create({
    data: {
      stepId: ev.stepId, evidenceId: ev.id, authorId: main.id, parentId: pin1.id, createdAt: pinAt(19, 25),
      body: 'Dạ mai bên em tô lại lớp 2, gửi ảnh sau khi sửa.',
    },
  });
  const pin2 = await prisma.comment.create({
    data: {
      stepId: ev.stepId, evidenceId: ev.id, authorId: owner.id, pinX: 0.7, pinY: 0.62, pinNo: 2, createdAt: pinAt(19, 14),
      body: 'Cạnh cửa bị mẻ, nhớ bo lại cạnh.',
    },
  });
  for (const pin of [pin1, pin2]) {
    await prisma.defect.create({
      data: {
        projectId: project.id, stepId: ev.stepId, raisedById: owner.id, evidenceId: ev.id, commentId: pin.id,
        title: `Ghim ${pin.pinNo} · ${ev.step.phase.code} ${ev.step.phase.name}: ${pin.body.slice(0, 140)}`,
      },
    });
  }
  // Vài bình luận thường để ô ảnh có số bình luận
  for (const c of created.filter((x) => x.daysAgo === 0).slice(0, 3)) {
    await prisma.comment.create({
      data: { stepId: (await prisma.evidence.findUniqueOrThrow({ where: { id: c.id } })).stepId, evidenceId: c.id, authorId: sup.id, body: 'Đã xem, ok.' },
    });
  }
  console.log(`Đã tạo ${created.length} ảnh/clip demo cho "${project.name}". Ảnh có ghim: ${ev.id}`);
}

main().finally(() => prisma.$disconnect());
