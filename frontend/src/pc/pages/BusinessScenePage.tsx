import SceneNewPage from './SceneNewPage';
import { hasCreation } from '../service/sceneCreation';
import { usePreferences } from '../../common/preferences/context';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';

import type { ScenarioDefinition } from '../../common/scenarios/catalog';
import type { DemoRepository } from '../../common/store/repository';
import { AppLink } from '../components/AppShell';
import { BUSINESS_SCENES, businessRecords, businessStatusLabel as statusLabel, recordId, recordLabel } from './businessScene';
import styles from './BusinessScenePage.module.css';
import ApprovalCenterPage from './ApprovalCenterPage';
import { useCurrentActor, useCurrentUser } from '../../app/currentUserContext';
import { businessPageReadValidator } from '../service/businessPageAccess';
import { accountResponsibilities } from '../service/accountResponsibilities';
import { PageAccessNotice } from '../components/PageAccessNotice';

interface Props {
  scenario: ScenarioDefinition;
  repository: DemoRepository;
  navigate(path: string): void;
  objectId?: string;
  formType?: string;
  children?: ReactElement;
}

const FIELD_LABELS: Record<string, string> = {
  title: '标题', name: '名称', subject: '主题', description: '说明', body: '正文',
  itemName: '物品', counterpartyName: '相对方', reason: '原因', returnReason: '退回原因',
  analysis: '调查分析', resolution: '处理结果', origin: '出发地', destination: '目的地',
  startDate: '开始日期', endDate: '结束日期', dueDate: '截止日期', startAt: '开始时间', endAt: '结束时间',
  resourceId: '预约资源', systemId: '申请系统', permissionId: '申请权限', applicantId: '申请人',
  actorId: '经办人', organizerId: '组织人'
};
const RELATION_LABELS: Record<string, string> = {
  clientId: '客户', meetingId: '会议', documentId: '文档', projectId: '项目', contactGroupId: '通讯分组', sourceId: '来源'
};
const LONG_FIELDS = new Set(['description', 'body', 'reason', 'returnReason', 'analysis', 'resolution']);
const RESET_SCOPE: Record<string, string> = {
  S01: '客户档案、问卷评估、产品匹配、复核及该事项处理记录',
  S02: '研报课题、文档版本、检查、审阅、发布及该事项处理记录',
  S03: '投行项目、分工、底稿、问题、质审及该事项处理记录',
  S04: '风险预警、关联证据、调查、复核及该事项处理记录',
  S05: '机构需求、路演、会议、资料包、邀请、纪要、回访及该事项处理记录'
};
interface DetailField { id: string; label: string; value: ReactNode }

function relationPath(field: string, value: string, record: Record<string, unknown>): string | null {
  if (field === 'clientId') return `/scenes/S01/objects/${encodeURIComponent(value)}`;
  if (field === 'meetingId') return `/scenes/O05/objects/${encodeURIComponent(value)}`;
  if (field === 'documentId') return `/scenes/O06/objects/${encodeURIComponent(value)}`;
  if (field === 'contactGroupId') return `/scenes/O02/objects/${encodeURIComponent(value)}`;
  if (field === 'projectId') return `/scenes/${value.startsWith('IBP-') ? 'S03' : 'O14'}/objects/${encodeURIComponent(value)}`;
  if (field === 'sourceId' && record.sourceType === 'client') return `/scenes/S01/objects/${encodeURIComponent(value)}`;
  if (field === 'sourceId' && record.sourceType === 'ib-project') return `/scenes/S03/objects/${encodeURIComponent(value)}`;
  return null;
}

export default function BusinessScenePage({ scenario, repository, navigate, objectId, formType, children }: Props): ReactElement {
  const { t } = usePreferences();
  const actorId = useCurrentActor();
  const identity = useCurrentUser();
  const [, setRevision] = useState(0);
  const [resetMessage, setResetMessage] = useState('');
  useEffect(() => repository.subscribe(() => setRevision((value) => value + 1)), [repository]);
  const config = BUSINESS_SCENES[scenario.id];
  const state = repository.snapshot();
  const records = businessRecords(state, scenario.id);
  const initialIds = useRef(new Set(records.map((item) => config ? recordId(item, config) : '')));
  useEffect(() => {
    if (!formType || !config) return;
    return repository.subscribe(() => {
      const created = businessRecords(repository.snapshot(), scenario.id)
        .find((item) => !initialIds.current.has(recordId(item, config)));
      if (created) navigate(`/scenes/${scenario.id}/objects/${encodeURIComponent(recordId(created, config))}`);
    });
  }, [config, formType, navigate, repository, scenario.id]);
  const current = objectId && config ? records.find((item) => recordId(item, config) === objectId) : undefined;
  const history = objectId ? state.auditEntries.filter((item) => item.entityId === objectId) : [];
  const base = `/scenes/${scenario.id}`;
  function label(item: Record<string, unknown>): string {
    if (scenario.id === 'O06') {
      return state.documentVersions.find(v => v.documentId === item.id && v.version === item.currentVersion)?.title ?? recordId(item, config);
    }
    if (scenario.id === 'S01') {
      return state.clients.find((client) => client.id === item.clientId)?.name ?? recordId(item, config);
    }
    if (scenario.id === 'S02') {
      return state.researchTopics.find((topic) => topic.id === item.topicId)?.title ?? recordLabel(item, config);
    }
    return recordLabel(item, config);
  }
  const client = scenario.id === 'S01' ? state.clients.find((item) => item.id === objectId) : undefined;

  function resetSelected(): void {
    if (!objectId || !config || !RESET_SCOPE[scenario.id]) return;
    if (!window.confirm(`${t('复位所选样例')} ${objectId}？\n恢复${RESET_SCOPE[scenario.id]}的虚构初始记录。`)) return;
    repository.resetSecuritiesExample(scenario.id, objectId);
    setResetMessage(`${objectId} ${t('已恢复初始演示记录。')}`);
    if (!businessRecords(repository.snapshot(), scenario.id).some((item) => recordId(item, config) === objectId)) navigate(base);
  }

  if (!config) return <>{children}</>;
  if (formType && scenario.id === 'S05' && !state.institutionProfiles.some(p => p.salesId === actorId)) {
    const users = state.employees.filter(e => e.active && state.institutionProfiles.some(p => p.salesId === e.id));
    return <PageAccessNotice title="新建机构需求" message="请切换到负责该机构的销售账户。" users={users} navigate={navigate} />;
  }
  if (formType && state.workflowProfile === 'coarse-roles' && !state.employees.find((employee) => employee.id === actorId)?.roles.includes('workflow-initiator')) {
    const users = (identity?.employees ?? state.employees).filter((employee) => employee.roles.includes('workflow-initiator')).map((employee) => ({ ...employee, responsibilities: ['发起与办理各类业务'] }));
    return <PageAccessNotice message={t('请切换到发起与办理账户。')} users={users} navigate={navigate} />;
  }

  if (objectId && !current) {
    return <section className={styles.page}><h1>未找到事项 {objectId}</h1><AppLink href={base} navigate={navigate}>返回{scenario.title}列表</AppLink></section>;
  }

  if (scenario.id === 'O08' && !objectId && !formType) return <ApprovalCenterPage repository={repository} navigate={navigate} />;

  if (!objectId && !formType) {
    const canCreate = !!config.forms?.length && (hasCreation(scenario.id) || ['S02', 'S03'].includes(scenario.id) || state.workflowProfile !== 'coarse-roles' || state.employees.find((employee) => employee.id === actorId)?.roles.includes('workflow-initiator'));
    return (
      <section className={`${styles.page} ${styles.listPanel}`} aria-label={`${scenario.title}事项列表`}>
        <header className={styles.listHeader}>
          <h2>已有事项</h2>
          {canCreate && <div className={styles.formLinks}>
            {config.forms?.map((form) => <AppLink key={form.type} href={`${base}/new/${form.type}`} navigate={navigate} className={styles.primaryLink}>{form.label}</AppLink>)}
          </div>}
        </header>
        {records.length > 0 ? <ul className={styles.list}>
          {records.map((item) => {
            const id = recordId(item, config);
            const title = label(item);
            return <li key={id}>
              <AppLink href={`${base}/objects/${encodeURIComponent(id)}`} navigate={navigate}>
                <strong>{title}</strong>
                <span className={styles.rowMeta}>
                  {title !== id && <span>{id}</span>}
                  {typeof item.status === 'string' && <span className={styles.status}>{statusLabel(item.status)}</span>}
                </span>
              </AppLink>
            </li>;
          })}
        </ul> : <p className={styles.empty}>暂无事项。</p>}
      </section>
    );
  }

  if (formType && !config.forms?.some((form) => form.type === formType)) {
    return <section className={styles.page}><h1>此场景没有该发起表单</h1><AppLink href={base} navigate={navigate}>返回事项列表</AppLink></section>;
  }

  const validateRead = objectId && !formType ? businessPageReadValidator(repository, scenario.id, objectId) : undefined;
  const readErrors = validateRead?.(actorId) ?? [];
  if (readErrors.length && validateRead) {
    const users = (identity?.employees ?? state.employees)
      .filter((employee) => employee.active && validateRead(employee.id).length === 0)
      .map((employee) => ({ ...employee, responsibilities: accountResponsibilities(employee, state, scenario.id) }));
    return <PageAccessNotice message={readErrors.flatMap((error) => error.messages).join(' ')} users={users} navigate={navigate} />;
  }

  const title = formType ? config.forms?.find((form) => form.type === formType)?.label : label(current ?? {});
  const fields: DetailField[] = [];
  if (current && scenario.id !== 'S04') {
    if (client) {
      fields.push(
        { id: 'kind', label: '客户类型', value: client.kind === 'institution' ? '机构客户' : '个人客户' },
        { id: 'manager', label: '客户经理', value: client.managerId },
        { id: 'identity', label: '证件资料', value: current.identityDocumentNo ? '已登记' : '待补充' },
        { id: 'contact', label: '联系方式', value: current.contactPhone ? '已登记' : '待补充' },
        { id: 'questionnaire', label: '风险问卷', value: current.questionnaire ? '已填写' : '待填写' }
      );
    }
    for (const [field, fieldLabel] of Object.entries(FIELD_LABELS)) {
      const value = current[field];
      const shownInTitle = value === title && ['title', 'name', 'subject', config.labelField].includes(field);
      if (typeof value === 'string' && value && !shownInTitle) {
        fields.push({ id: field, label: fieldLabel, value });
      }
    }
    for (const [field, fieldLabel] of Object.entries(RELATION_LABELS)) {
      const value = current[field];
      if (typeof value === 'string' && value && value !== objectId) {
        const path = relationPath(field, value, current);
        fields.push({ id: field, label: fieldLabel, value: path ? <AppLink href={path} navigate={navigate}>{value}</AppLink> : value });
      }
    }
  }

  return (
    <div className={`${styles.page} ${formType ? styles.newPage : styles.detailPage}`}>
      <header className={styles.detailHeader}>
        <nav aria-label={t('事项导航')} className={styles.detailNav}>
          <AppLink href={base} navigate={navigate}>
            <span aria-hidden="true">← </span>{t(scenario.title)} · {t('事项列表')}
          </AppLink>
        </nav>
        {(formType || scenario.id !== 'S04') && <h1>{title}</h1>}
        {current && scenario.id !== 'S04' && <p className={styles.detailMeta}>
          <span>{objectId}</span>
          {typeof current.status === 'string' && <span className={styles.status}>{statusLabel(current.status)}</span>}
          {typeof current.businessVersion === 'number' && <span>{t('版本')} {current.businessVersion}</span>}
        </p>}
        {objectId && RESET_SCOPE[scenario.id] && !history.some(entry => entry.action === 'create') && (
          <button className={styles.resetButton} type="button" onClick={resetSelected}>{t('复位所选样例')}</button>
        )}
      </header>
      {resetMessage && <p role="status">{resetMessage}</p>}
      {fields.length > 0 && <section className={styles.businessContent} aria-label="业务信息">
        <dl className={styles.detailFields}>
          {fields.map(({ id, label: fieldLabel, value }) => <div key={id} className={LONG_FIELDS.has(id) ? styles.longField : undefined}>
            <dt>{fieldLabel}</dt>
            <dd>{value}</dd>
          </div>)}
        </dl>
      </section>}
      {formType && hasCreation(scenario.id)
        ? <SceneNewPage key={actorId} scene={scenario.id} repository={repository} />
        : children}
      {scenario.id !== 'S04' && history.length > 0 && <details className={styles.businessContent}>
        <summary>处理记录（{history.length}）</summary>
        <ol>{history.map((entry) => <li key={entry.id}>{entry.at} · {entry.action} · {entry.fromStatus ? statusLabel(entry.fromStatus) : '发起'} → {statusLabel(entry.toStatus)}</li>)}</ol>
      </details>}
    </div>
  );
}
