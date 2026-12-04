import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ContractType } from '@prisma/client';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { CONTRACT_TYPE_ORDER, STANDARD_TEMPLATE_NAME, templatePhaseAppliesToContract } from '../projects/contract-scope.util';
import { AdminGuard } from './admin.controller';

class PhaseDto {
  @IsOptional() @IsString() @MinLength(1) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(365) defaultDurationDays?: number;
  @IsOptional() @IsInt() order?: number;
}

class StepDto {
  @IsOptional() @IsString() @MinLength(1) name?: string;
  @IsOptional() @IsString() acceptance?: string;
  @IsOptional() @IsBoolean() mandatory?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(20) minPhotos?: number;
  @IsOptional() @IsBoolean() requiresVideo?: boolean;
  @IsOptional() @IsInt() order?: number;
}

const contractPipe = new ParseEnumPipe(ContractType);
const fullInclude = {
  phases: { orderBy: { order: 'asc' as const }, include: { steps: { orderBy: { order: 'asc' as const } } } },
};

/**
 * Bộ bước mẫu theo hình thức hợp đồng (yêu cầu giám đốc 2026-12): mỗi hình thức có thể có bộ bước
 * riêng, sao chép từ quy trình chuẩn rồi admin sửa. Quy trình chuẩn do seed ghi đè nên chỉ đọc.
 * Sửa mẫu KHÔNG đụng dự án đã tạo — mẫu chỉ là nguồn copy lúc tạo dự án.
 */
@UseGuards(AuthGuard, AdminGuard)
@Controller('admin/templates')
export class AdminTemplatesController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async overview() {
    const own = await this.prisma.processTemplate.findMany({
      where: { contractType: { not: null } },
      select: { contractType: true, _count: { select: { phases: true } } },
    });
    return CONTRACT_TYPE_ORDER.map((c) => {
      const t = own.find((o) => o.contractType === c.value);
      return { ...c, custom: !!t, phaseCount: t?._count.phases ?? null };
    });
  }

  @Get(':contractType')
  async get(@Param('contractType', contractPipe) contractType: ContractType) {
    const own = await this.prisma.processTemplate.findUnique({ where: { contractType }, include: fullInclude });
    if (own) return { custom: true, templateId: own.id, phases: own.phases };
    const std = await this.prisma.processTemplate.findFirst({ where: { name: STANDARD_TEMPLATE_NAME }, include: fullInclude });
    return {
      custom: false,
      templateId: null,
      phases: (std?.phases ?? []).filter((p) => templatePhaseAppliesToContract(p.scope, contractType)),
    };
  }

  /** Tạo bộ bước riêng bằng cách sao chép quy trình chuẩn (đã lọc theo hình thức hợp đồng). */
  @Post(':contractType/fork')
  async fork(@Param('contractType', contractPipe) contractType: ContractType) {
    if (await this.prisma.processTemplate.findUnique({ where: { contractType } })) {
      throw new BadRequestException('Hình thức này đã có bộ bước riêng');
    }
    const std = await this.prisma.processTemplate.findFirst({ where: { name: STANDARD_TEMPLATE_NAME }, include: fullInclude });
    if (!std) throw new NotFoundException('Chưa có quy trình chuẩn');
    const label = CONTRACT_TYPE_ORDER.find((c) => c.value === contractType)?.label ?? contractType;
    await this.prisma.processTemplate.create({
      data: {
        name: `Bộ bước — ${label}`,
        version: std.version,
        contractType,
        phases: {
          create: std.phases
            .filter((p) => templatePhaseAppliesToContract(p.scope, contractType))
            .map((p) => ({
              code: p.code,
              order: p.order,
              name: p.name,
              defaultDurationDays: p.defaultDurationDays,
              scope: p.scope,
              steps: {
                create: p.steps.map((s) => ({
                  order: s.order,
                  name: s.name,
                  acceptance: s.acceptance,
                  mandatory: s.mandatory,
                  minPhotos: s.minPhotos,
                  requiresVideo: s.requiresVideo,
                  floorLabel: s.floorLabel,
                })),
              },
            })),
        },
      },
    });
    return this.get(contractType);
  }

  /** Bỏ bộ bước riêng — hình thức này quay về dùng quy trình chuẩn. */
  @Delete(':contractType')
  async reset(@Param('contractType', contractPipe) contractType: ContractType) {
    await this.prisma.processTemplate.deleteMany({ where: { contractType } });
    return this.get(contractType);
  }

  @Post(':contractType/phases')
  async addPhase(@Param('contractType', contractPipe) contractType: ContractType, @Body() dto: PhaseDto) {
    const t = await this.own(contractType);
    if (!dto.name?.trim()) throw new BadRequestException('Cần tên hạng mục');
    const phases = await this.prisma.templatePhase.findMany({ where: { templateId: t.id }, select: { code: true, order: true } });
    const maxOrder = Math.max(0, ...phases.map((p) => p.order));
    // Mã kiểu B-xx nối tiếp, tránh trùng mã đã có.
    let n = maxOrder + 1;
    while (phases.some((p) => p.code === `B-${String(n).padStart(2, '0')}`)) n++;
    return this.prisma.templatePhase.create({
      data: {
        templateId: t.id,
        code: `B-${String(n).padStart(2, '0')}`,
        order: maxOrder + 1,
        name: dto.name.trim(),
        defaultDurationDays: dto.defaultDurationDays ?? 7,
      },
      include: { steps: true },
    });
  }

  @Patch('phases/:id')
  async updatePhase(@Param('id') id: string, @Body() dto: PhaseDto) {
    await this.ownPhase(id);
    return this.prisma.templatePhase.update({
      where: { id },
      data: { name: dto.name?.trim(), defaultDurationDays: dto.defaultDurationDays, order: dto.order },
    });
  }

  @Delete('phases/:id')
  async deletePhase(@Param('id') id: string) {
    await this.ownPhase(id);
    await this.prisma.templatePhase.delete({ where: { id } });
    return { ok: true };
  }

  @Post('phases/:id/steps')
  async addStep(@Param('id') phaseId: string, @Body() dto: StepDto) {
    await this.ownPhase(phaseId);
    if (!dto.name?.trim()) throw new BadRequestException('Cần tên bước');
    const last = await this.prisma.templateStep.findFirst({ where: { phaseId }, orderBy: { order: 'desc' } });
    return this.prisma.templateStep.create({
      data: {
        phaseId,
        order: (last?.order ?? 0) + 1,
        name: dto.name.trim(),
        acceptance: dto.acceptance?.trim() || null,
        mandatory: dto.mandatory ?? true,
        minPhotos: dto.minPhotos ?? 2,
        requiresVideo: dto.requiresVideo ?? false,
      },
    });
  }

  @Patch('steps/:id')
  async updateStep(@Param('id') id: string, @Body() dto: StepDto) {
    await this.ownStep(id);
    return this.prisma.templateStep.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        acceptance: dto.acceptance === undefined ? undefined : dto.acceptance.trim() || null,
        mandatory: dto.mandatory,
        minPhotos: dto.minPhotos,
        requiresVideo: dto.requiresVideo,
        order: dto.order,
      },
    });
  }

  @Delete('steps/:id')
  async deleteStep(@Param('id') id: string) {
    await this.ownStep(id);
    await this.prisma.templateStep.delete({ where: { id } });
    return { ok: true };
  }

  private async own(contractType: ContractType) {
    const t = await this.prisma.processTemplate.findUnique({ where: { contractType } });
    if (!t) throw new BadRequestException('Hãy tạo bộ bước riêng cho hình thức này trước');
    return t;
  }

  private async ownPhase(id: string) {
    const p = await this.prisma.templatePhase.findUnique({ where: { id }, include: { template: true } });
    if (!p) throw new NotFoundException();
    if (!p.template.contractType) throw new BadRequestException('Quy trình chuẩn chỉ đọc — hãy tạo bộ bước riêng');
    return p;
  }

  private async ownStep(id: string) {
    const s = await this.prisma.templateStep.findUnique({ where: { id }, include: { phase: { include: { template: true } } } });
    if (!s) throw new NotFoundException();
    if (!s.phase.template.contractType) throw new BadRequestException('Quy trình chuẩn chỉ đọc — hãy tạo bộ bước riêng');
    return s;
  }
}
