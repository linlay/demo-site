import { usePreferences } from '../../common/preferences/context';
import { ApiError, type DemoApi, type DemoSession, type ReportFilter } from '@app/api';
import { AwcpActionError, useAwcpAction, type AwcpActionRegistration, type JsonObject } from '@app/awcp';
import { useEffect, useState, type FormEvent, type ReactElement } from 'react';

import { completed, describeAction } from '../../common/awcp/contracts';
import { useDemoSession } from '../hooks/useDemoSession';
import { useReportQuery } from '../hooks/useReportQuery';
import styles from './AnalysisPage.module.css';
import { AnalysisCharts } from '../components/AnalysisCharts';
import { useCurrentUser } from '../../app/currentUserContext';
import { useBrowserPath } from '../routes/useBrowserPath';
import { PageAccessNotice } from '../components/PageAccessNotice';
import { DateField } from '../components/DateField';
import { SelectField } from '../components/SelectField';

const INITIAL: ReportFilter = { dataSource: 'business', from: '', to: '', departmentId: '', scenarioId: '', status: '', groupBy: 'month', page: 1, pageSize: 20 };
const SCENES: Record<string, string> = { O08: '通用审批', O09: '差旅报销', O11: '采购申请', O12: '合同用印', O15: 'IT 服务' };
const STATUSES: Record<string, string> = { pending: '待处理', approved: '已完成', returned: '已退回', withdrawn: '已撤回', draft: '草稿' };

export default function AnalysisPage(): ReactElement {
  const { t } = usePreferences();
  const demo = useDemoSession();
  const identity = useCurrentUser();
  const { navigate } = useBrowserPath();
  if (identity?.employees.some((employee) => employee.roles.includes('workflow-analyst')) && !identity.user?.roles.includes('workflow-analyst')) return <PageAccessNotice message={t('周宁负责数据分析，可查看全局统计与业务明细。')} users={identity.employees.filter((employee) => employee.roles.includes('workflow-analyst')).map((employee) => ({ ...employee, responsibilities: ['数据分析', '查看全局统计与业务明细'] }))} navigate={navigate} />;
  return demo ? <AnalysisView api={demo.api} session={demo.session} /> : <p role="alert">{t("请连接演示服务后查看数据分析。")}</p>;
}

function AnalysisView({ api, session }: { api: DemoApi; session: DemoSession }): ReactElement {
  const { t, locale } = usePreferences();
  const money = (cents: number): string => (cents / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [draft, setDraft] = useState(INITIAL);
  const { result, loading, error, query } = useReportQuery(api);
  useEffect(() => { void query(INITIAL).catch(() => undefined); }, [query]);
  const execute = (filter: ReportFilter) => { setDraft(filter); void query(filter).catch(() => undefined); };

  const queryAction: AwcpActionRegistration<JsonObject & ReportFilter> = {
    action: 'demo.analysis.query', title: '查询业务数据分析',
    description: describeAction({ purpose: '查询实时业务或虚构历史样本的汇总、分组和分页明细。', prerequisites: '已建立演示会话。', parameters: '日期、部门、场景、状态、分组和分页；空字符串表示不筛选。', effects: '只读查询，不修改业务记录。', result: '返回样本数量、金额、完成数、逾期数、平均耗时和明细。', failures: '无效条件、会话过期、重置冲突或网络错误。' }),
    inputSchema: {
      type: 'object', additionalProperties: false,
      required: ['from', 'to', 'departmentId', 'scenarioId', 'status', 'groupBy', 'page', 'pageSize'],
      properties: {
        dataSource: { type: 'string', enum: ['business', 'historical-fixtures'] },
        kind: { type: 'string', enum: ['', 'approval', 'travel', 'expense'] },
        from: { type: 'string', pattern: '^(|[0-9]{4}-[0-9]{2}-[0-9]{2})$' },
        to: { type: 'string', pattern: '^(|[0-9]{4}-[0-9]{2}-[0-9]{2})$' },
        departmentId: { type: 'string', pattern: '^(|DEP-[0-9]{3})$' },
        scenarioId: { type: 'string', enum: ['', 'O08', 'O09', 'O11', 'O12', 'O15'] },
        status: { type: 'string', enum: ['', 'pending', 'approved', 'returned', 'withdrawn', 'draft'] },
        groupBy: { type: 'string', enum: ['month', 'department', 'scenario', 'status'] },
        page: { type: 'integer', minimum: 1, maximum: 100000 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 }
      }
    },
    examples: [{ ...INITIAL }],
    invoke: async (args, context) => {
      setDraft({ ...args });
      try {
        const next = await query(args, context.signal);
        return completed({ generation: next.generation, filter: { ...next.filter }, summary: { ...next.summary }, groups: next.groups.map((row) => ({ ...row })), items: next.items.map((row) => ({ ...row })) });
      } catch (error) {
        if (error instanceof ApiError) throw new AwcpActionError('action.analysis-query-failed', error.message, { apiCode: error.failure.code });
        throw error;
      }
    }
  };
  useAwcpAction(queryAction);

  function submit(event: FormEvent): void { event.preventDefault(); execute({ ...draft, page: 1 }); }
  function label(key: string): string {
    return t(SCENES[key] ?? STATUSES[key] ?? session.departments.find((department) => department.id === key)?.name ?? key);
  }
  function drill(key: string, groupBy = result?.filter.groupBy): void {
    if (!result) return;
    const filter = { ...result.filter, page: 1 };
    if (groupBy === 'month') {
      // Intersect the month with the existing date filter, do not broaden partial-month queries.
      const [year, month] = key.split('-').map(Number);
      const from = `${key}-01`;
      const to = `${key}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
      filter.from = filter.from && filter.from > from ? filter.from : from;
      filter.to = filter.to && filter.to < to ? filter.to : to;
    } else if (groupBy === 'department') filter.departmentId = key;
    else if (groupBy === 'scenario') filter.scenarioId = key;
    else filter.status = key;
    execute(filter);
  }
  const max = Math.max(1, ...(result?.groups.map((group) => group.count) ?? []));
  const advancedCount = [draft.departmentId, draft.scenarioId, draft.status, draft.groupBy !== 'month'].filter(Boolean).length;

  return <section className={styles.page} aria-label={t("业务数据分析")}>
    <form className={styles.filters} onSubmit={submit}>
      <label className={styles.sourceField}>{t('数据来源')}
        <SelectField
          label={t('数据来源')}
          value={draft.dataSource ?? 'business'}
          options={[
            { value: 'business', label: t('实时办理数据') },
            { value: 'historical-fixtures', label: t('历史演示样本') }
          ]}
          onChange={(dataSource) => setDraft({ ...INITIAL, dataSource })}
        />
      </label>
      {draft.dataSource === 'business' && <label>{t('单据类型')}
        <SelectField
          label={t('单据类型')}
          value={draft.kind ?? ''}
          options={[
            { value: '', label: t('全部类型') },
            { value: 'approval', label: t('通用审批') },
            { value: 'travel', label: t('差旅预算') },
            { value: 'expense', label: t('费用报销') }
          ]}
          onChange={(kind) => setDraft({ ...draft, kind })}
        />
      </label>}
      <div className={styles.dateRange}>
        <label>{t("开始日期")}<DateField value={draft.from} onChange={(from) => setDraft({ ...draft, from })} /></label>
        <label>{t("结束日期")}<DateField value={draft.to} onChange={(to) => setDraft({ ...draft, to })} /></label>
      </div>
      <div className={styles.buttons}><button type="submit" disabled={loading}>{t("查询分析")}</button><button type="button" disabled={loading} onClick={() => execute(INITIAL)}>{t("清空条件")}</button></div>
      <details className={styles.moreFilters}>
        <summary>{locale === 'zh-CN' ? '更多条件' : 'More filters'}{advancedCount > 0 && ` (${advancedCount})`}</summary>
        <div className={styles.advancedFilters}>
          <label className={styles.departmentField}>{t('部门')}
            <SelectField
              label={t('部门')}
              value={draft.departmentId}
              options={[{ value: '', label: t('全部部门') }, ...session.departments.map(({ id, name }) => ({ value: id, label: name }))]}
              onChange={(departmentId) => setDraft({ ...draft, departmentId })}
            />
          </label>
          <label>{t('业务类型')}
            <SelectField
              label={t('业务类型')}
              value={draft.scenarioId}
              options={[
                { value: '', label: t('全部类型') },
                ...Object.entries(SCENES)
                  .filter(([key]) => draft.dataSource !== 'business' || key === 'O08' || key === 'O09')
                  .map(([value, label]) => ({ value, label: t(label) }))
              ]}
              onChange={(scenarioId) => setDraft({ ...draft, scenarioId })}
            />
          </label>
          <label>{t('状态')}
            <SelectField
              label={t('状态')}
              value={draft.status}
              options={[
                { value: '', label: t('全部状态') },
                ...Object.entries(STATUSES)
                  .filter(([key]) => draft.dataSource === 'business' || key !== 'draft')
                  .map(([value, label]) => ({ value, label: t(label) }))
              ]}
              onChange={(status) => setDraft({ ...draft, status })}
            />
          </label>
          <label>{t('分组方式')}
            <SelectField
              label={t('分组方式')}
              value={draft.groupBy}
              options={[
                { value: 'month', label: t('按月份') },
                { value: 'department', label: t('按部门') },
                { value: 'scenario', label: t('按业务') },
                { value: 'status', label: t('按状态') }
              ]}
              onChange={(groupBy) => setDraft({ ...draft, groupBy })}
            />
          </label>
        </div>
      </details>
    </form>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {loading && <p role="status">{t("正在查询…")}</p>}
    {result && <div aria-busy={loading}>
      <div className={styles.metrics}>
        <article><span>{t("业务样本")}</span><strong>{result.summary.count.toLocaleString()}</strong></article>
        <article><span>{t("金额合计（元）")}</span><strong className={styles.amount}>{money(result.summary.amountCents)}</strong></article>
        <article><span>{t("完成率")}</span><strong>{result.summary.count ? `${(100 * result.summary.approved / result.summary.count).toFixed(1)}%` : '—'}</strong></article>
        <article><span>{t("平均完成耗时")}</span><strong>{result.summary.averageHours === null ? '—' : `${result.summary.averageHours.toFixed(1)} ${t('小时')}`}</strong></article>
        <article><span>{t("逾期未办")}</span><strong>{result.summary.overdue.toLocaleString()}</strong></article>
      </div>
      <AnalysisCharts api={api} result={result} disabled={loading} label={label} drill={drill} />
      <details className={styles.panel}><summary>{t("分组分布")}</summary><p>{t("点击分组查看对应明细。")}</p>
        {!result.groups.length && <p>{t("当前条件没有匹配的样本。")}</p>}
        <div className={styles.groups}>{result.groups.map((group) => <button key={group.key} type="button" disabled={loading} className={styles.group} onClick={() => drill(group.key)} aria-label={locale === 'zh-CN' ? `查看${label(group.key)}的 ${group.count} 条明细` : `View ${group.count} records for ${label(group.key)}`}>
          <span>{label(group.key)}</span><span className={styles.track}><span style={{ width: `${group.count / max * 100}%` }} /></span><strong>{group.count.toLocaleString()}</strong>
        </button>)}</div>
      </details>
      <section className={`${styles.panel} ${styles.resultsPanel}`}><h2>{t("业务明细")}</h2><div className={styles.tableScroll}><table><caption className={styles.srOnly}>{t("当前条件下的业务明细")}</caption><thead><tr><th>{t("事项")}</th><th>{t("部门")}</th><th>{t("状态")}</th><th>{t("金额（元）")}</th><th>{t("日期")}</th><th>{t("耗时（小时）")}</th></tr></thead><tbody>
        {result.items.map((row) => <tr key={row.id}><td><strong>{result.filter.dataSource === 'business' ? <a href={`/scenes/${row.scenarioId}/objects/${row.id}`}>{row.title}</a> : row.title}</strong><small>{row.id} · {row.ownerId}</small></td><td>{label(row.departmentId)}</td><td>{t(STATUSES[row.status])}{row.overdue ? ` · ${t('逾期')}` : ''}</td><td>{money(row.amountCents)}</td><td>{row.createdOn}</td><td>{row.durationHours ?? '—'}</td></tr>)}
        {!result.items.length && <tr><td colSpan={6}>{t("暂无数据")}</td></tr>}
      </tbody></table></div><nav className={styles.pagination} aria-label={t("分析明细分页")}>
        <span>{locale === 'zh-CN' ? `共 ${result.summary.count} 条 · 第 ${result.filter.page} 页` : `${result.summary.count} records · Page ${result.filter.page}`}</span>
        <button type="button" disabled={loading || result.filter.page <= 1} onClick={() => execute({ ...result.filter, page: result.filter.page - 1 })}>{t("上一页")}</button>
        <button type="button" disabled={loading || result.filter.page * result.filter.pageSize >= result.summary.count} onClick={() => execute({ ...result.filter, page: result.filter.page + 1 })}>{t("下一页")}</button>
      </nav></section>
    </div>}
  </section>;
}
