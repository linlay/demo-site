import type { AwcpFieldError, JsonObject } from '@app/awcp';
import { businessError, fieldError } from '../../common/awcp/contracts';
import type { DemoState, BusinessAuditEntry } from '../../common/fixtures/types';
import type { DemoRepository } from '../../common/store/repository';
import { materialReasons } from './institutionService';

export const creation = {
  S01: { type: 'client', label: '新建客户档案', action: 'securities.client.create', entity: 'client' },
  S04: { type: 'alert', label: '新建风险预警', action: 'securities.alert.create', entity: 'risk-alert' },
  S05: {
    type: 'need',
    label: '新建机构需求',
    action: 'securities.institution.need.create',
    entity: 'institution-need'
  },
  O06: { type: 'document', label: '新建文档', action: 'office.document.create', entity: 'document' },
  O07: { type: 'row', label: '新增表格行', action: 'office.sheet.row.create', entity: 'sheet-row' }
} as const;
export type CreationScene = keyof typeof creation;
export function hasCreation(scene: string): scene is CreationScene {
  return Object.hasOwn(creation, scene);
}
type Option = { id: string; name: string };
export interface Field {
  key: string;
  label: string;
  options?: Option[];
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}
export function creationFields(scene: CreationScene, state: DemoState, actor: string, values: JsonObject): Field[] {
  const title = (label: string): Field => ({ key: 'title', label, maxLength: 80 });
  switch (scene) {
    case 'S01':
      return [
        title('客户名称'),
        {
          key: 'kind',
          label: '客户类型',
          options: [
            { id: 'individual', name: '个人客户' },
            { id: 'institution', name: '机构客户' }
          ]
        }
      ];
    case 'O07':
      return [
        title('行名称'),
        { key: 'departmentId', label: '所属部门', options: state.departments },
        { key: 'amountCents', label: '金额（分）', minimum: 0, maximum: 100000000 }
      ];
    case 'O06':
      return [
        title('文档标题'),
        {
          key: 'reviewerId',
          label: '审阅人',
          options: state.employees.filter((e) => e.active && e.id !== actor && e.roles.includes('reviewer'))
        },
        { key: 'content', label: '正文', maxLength: 2000 }
      ];
    case 'S04': {
      const rule = state.riskRules.find((r) => r.id === values.ruleId) ?? state.riskRules[0];
      const project = rule.requiredEvidenceKinds.includes('project-metric');
      return [
        title('预警标题'),
        {
          key: 'ruleId',
          label: '监控规则',
          options: state.riskRules.map((r) => ({
            id: r.id,
            name: r.name + '（阈值 ' + r.threshold + ' ' + r.unit + '）'
          }))
        },
        {
          key: 'sourceId',
          label: project ? '关联投行项目' : '关联客户',
          options: project ? state.ibProjects.map((p) => ({ id: p.id, name: p.title })) : state.clients
        },
        {
          key: 'observedValue',
          label: '观测值（' + rule.unit + '）',
          minimum: rule.threshold,
          maximum: Number.MAX_SAFE_INTEGER
        }
      ];
    }
    case 'S05': {
      const profiles = state.institutionProfiles.filter((p) => p.salesId === actor);
      const profile = profiles.find((p) => p.id === values.institutionId) ?? profiles[0];
      return [
        title('需求标题'),
        {
          key: 'institutionId',
          label: '服务机构',
          options: profiles.map((p) => ({
            id: p.id,
            name: state.clients.find((c) => c.id === p.clientId)?.name ?? p.id
          }))
        },
        {
          key: 'materialId',
          label: '申请资料',
          options: state.institutionMaterials
            .filter((m) => profile && !materialReasons(state, profile, [m.id]).length)
            .map((m) => ({ id: m.id, name: m.title }))
        }
      ];
    }
  }
}
function next(prefix: string, items: { id: string }[]): string {
  const used = new Set(items.map((i) => i.id));
  for (let i = 1; i <= 999; i++) {
    const id = prefix + '-' + String(i).padStart(3, '0');
    if (!used.has(id)) return id;
  }
  throw businessError('action.limit', '演示编号已用完。');
}
function fingerprint(input: JsonObject) {
  return JSON.stringify(input, Object.keys(input).sort());
}
export function validateCreation(state: DemoState, scene: CreationScene, input: JsonObject): AwcpFieldError[] {
  const actor = state.employees.find((e) => e.id === input.actorId && e.active);
  if (
    !actor ||
    (state.workflowProfile === 'coarse-roles' && !actor.roles.includes('workflow-initiator')) ||
    (scene === 'S04' && !actor.roles.includes('risk-monitor')) ||
    (scene === 'S05' && !actor.roles.includes('institution-sales'))
  )
    return [fieldError(['actorId'], '请切换到有权发起该事项的账户。')];
  if (typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(input.idempotencyKey))
    return [fieldError(['idempotencyKey'], '请提供有效幂等键。')];
  const previous = state.idempotencyRecords.find((r) => r.key === input.idempotencyKey);
  if (previous)
    return previous.operation === creation[scene].action && previous.fingerprint === fingerprint(input)
      ? []
      : [fieldError(['idempotencyKey'], '幂等键已用于其他操作。')];
  const errors: AwcpFieldError[] = [];
  for (const field of creationFields(scene, state, actor.id, input)) {
    const value = input[field.key];
    if (field.options) {
      if (!field.options.some((o) => o.id === value))
        errors.push(fieldError([field.key], '请选择有效的' + field.label + '。'));
    } else if (field.minimum !== undefined) {
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < field.minimum ||
        value > (field.maximum ?? Infinity)
      )
        errors.push(fieldError([field.key], field.label + '须为范围内的整数。'));
    } else if (typeof value !== 'string' || !value.trim() || value.length > (field.maxLength ?? 80))
      errors.push(fieldError([field.key], '请正确填写' + field.label + '。'));
  }
  return errors;
}
export function createItem(repository: DemoRepository, scene: CreationScene, input: JsonObject) {
  return repository.transact((state) => {
    const errors = validateCreation(state, scene, input);
    if (errors.length) throw businessError('action.invalid-input', errors[0].messages[0]);
    const previous = state.idempotencyRecords.find((r) => r.key === input.idempotencyKey);
    if (previous) return { id: previous.resultId, businessVersion: 1, status: previous.resultStatus };
    const actorId = String(input.actorId);
    const title = String(input.title).trim();
    const createdAt = repository.clock.now();
    const status = scene === 'S04' || scene === 'S05' ? 'new' : 'draft';
    let id: string;
    switch (scene) {
      case 'S01':
        id = next('CLI', state.clients);
        state.clients.push({
          id,
          name: title,
          kind: input.kind === 'institution' ? 'institution' : 'individual',
          managerId: actorId,
          riskLevel: 1
        });
        state.clientCases.push({
          clientId: id,
          status: 'draft',
          businessVersion: 1,
          identityDocumentNo: null,
          contactPhone: null,
          questionnaire: null,
          archivedAt: null
        });
        break;
      case 'O07':
        id = next('SROW', state.sheetRows);
        state.sheetRows.push({
          id,
          label: title,
          departmentId: String(input.departmentId),
          amountCents: Number(input.amountCents),
          status: 'draft',
          businessVersion: 1
        });
        break;
      case 'O06': {
        id = next('DOC', state.officeDocuments);
        state.officeDocuments.push({
          id,
          source: '文档中心',
          ownerId: actorId,
          reviewerId: String(input.reviewerId),
          currentVersion: 1,
          businessVersion: 1,
          status: 'draft'
        });
        const blocks = state.documentVersions.flatMap((v) => v.blocks);
        const heading = { id: next('DBLK', blocks), kind: 'heading' as const, text: title };
        const content = String(input.content).trim();
        state.documentVersions.push({
          id: next('DOCVER', state.documentVersions),
          documentId: id,
          version: 1,
          title,
          content,
          authorId: actorId,
          createdAt,
          blocks: [heading, { id: next('DBLK', [...blocks, heading]), kind: 'paragraph', text: content }]
        });
        break;
      }
      case 'S04': {
        id = next('RALT', state.riskAlerts);
        const rule = state.riskRules.find((r) => r.id === input.ruleId);
        if (!rule) throw businessError('action.invalid-input', '监控规则不存在。');
        const sourceType = rule.requiredEvidenceKinds.includes('project-metric') ? 'ib-project' : 'client';
        const sourceId = String(input.sourceId);
        state.riskAlerts.push({
          id,
          title,
          sourceType,
          sourceId,
          ruleId: rule.id,
          ruleVersion: rule.version,
          observedValue: Number(input.observedValue),
          status: 'new',
          businessVersion: 1,
          createdAt,
          assigneeId: null,
          latestReviewId: null,
          latestInvestigationId: null,
          completedAt: null
        });
        for (const kind of rule.requiredEvidenceKinds) {
          state.riskEvidence.push({
            id: next('REVD', state.riskEvidence),
            alertId: id,
            sourceType,
            sourceId,
            kind,
            summary: title + ' · ' + rule.name + '（演示材料）',
            verified: true
          });
        }
        break;
      }
      case 'S05':
        id = next('SNEED', state.institutionNeeds);
        state.institutionNeeds.push({
          id,
          title,
          institutionId: String(input.institutionId),
          requestedMaterialIds: [String(input.materialId)],
          createdAt,
          status: 'new',
          returnReason: null,
          roadshowId: null,
          businessVersion: 1
        });
        break;
    }
    const audit: BusinessAuditEntry = {
      id: next('AUD', state.auditEntries),
      entityType: creation[scene].entity,
      entityId: id,
      actorId,
      at: createdAt,
      fromStatus: null,
      toStatus: status,
      businessVersion: 1,
      action: 'create',
      note: title
    };
    state.auditEntries.push(audit);
    state.idempotencyRecords.push({
      key: String(input.idempotencyKey),
      operation: creation[scene].action,
      fingerprint: fingerprint(input),
      resultId: id,
      resultStatus: status,
      resultVersion: 1
    });
    return { id, businessVersion: 1, status };
  });
}
