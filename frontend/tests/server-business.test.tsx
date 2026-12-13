import { DemoApi, type ApprovalCenterRecord, type BusinessPage, type BusinessTask, type DemoSession } from '@app/api';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { act, Simulate } from 'react-dom/test-utils';
import { expect, it, vi } from 'vitest';
import { DemoSessionContext } from '../src/app/demoSessionContext';
import { AppProviders } from '../src/app/AppProviders';
import ServerBusinessPage from '../src/pc/pages/ServerBusinessPage';
import { BusinessService } from '../src/pc/service/businessService';
import { resolveRoute, scopeKeyForRoute } from '../src/pc/routes/route';
import { siteForRoute } from '../src/common/awcp/site';

const session: DemoSession = {
  id: 'workspace',
  generation: 'g1',
  seed: 1,
  datasetVersion: 'test',
  profile: 'acceptance',
  simulatedAt: '2026-09-20T01:00:00Z',
  expiresAt: '2090-01-01T00:00:00Z',
  recordCount: 48,
  employees: [
    { id: 'EMP-001', departmentId: 'DEP-001', name: '虚构申请人', roles: ['employee'], active: true },
    { id: 'EMP-002', departmentId: 'DEP-001', name: '虚构主管', roles: ['employee', 'manager'], active: true }
  ],
  departments: [{ id: 'DEP-001', name: '虚构部门' }]
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

it('uses workbench cards to switch task lists and links task titles to their detail routes', async () => {
  const overdueTask: BusinessTask = {
    id: 'TODO-001',
    title: '已逾期申请',
    assigneeId: 'EMP-002',
    sourceType: 'approval',
    sourceId: 'APPR-001',
    scenarioId: 'O08',
    dueAt: '2026-09-19T01:00:00Z',
    status: 'open',
    completedAt: null,
    completedBy: null,
    outcome: null,
    sourceStatus: 'submitted',
    sourceVersion: 1
  };
  const futureTask = {
    ...overdueTask,
    id: 'TODO-002',
    title: '未到期申请',
    sourceId: 'APPR-002',
    dueAt: '2026-09-21T01:00:00Z'
  };
  const doneTask: BusinessTask = {
    ...overdueTask,
    id: 'TODO-003',
    title: '已办结申请',
    sourceId: 'APPR-003',
    status: 'done',
    completedAt: session.simulatedAt,
    completedBy: 'EMP-002',
    outcome: 'return'
  };
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    const operation = String(url).split('/').at(-1);
    const metadata = { generation: session.generation, revision: 0 };
    if (operation === 'workbench_summary') return json({ ...metadata, pending: 2, done: 1, overdue: 1 });
    const input = JSON.parse(String(init?.body));
    const items = operation === 'done_query' ? [doneTask] : input.overdueOnly ? [overdueTask] : [overdueTask, futureTask];
    return json({ ...metadata, items, total: items.length, page: 1, pageSize: 20 });
  });
  const api = new DemoApi(fetcher);
  api.adoptSession(session);
  const route = resolveRoute('/scenes/O01');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const navigate = vi.fn();
  try {
    await act(async () =>
      root.render(
        <DemoSessionContext.Provider
          value={{ session, api, reset: async () => undefined, refresh: async () => undefined }}
        >
          <AppProviders site={siteForRoute(route)} scopeKey={scopeKeyForRoute(route)}>
            <ServerBusinessPage scene="O01" navigate={navigate} />
          </AppProviders>
        </DemoSessionContext.Provider>
      )
    );

    const cards = [...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')];
    expect(cards.map((card) => card.textContent)).toEqual(['待办2', '已办1', '逾期未办1']);
    expect(cards[0].getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain(futureTask.title);

    await act(async () => cards[2].click());
    expect(cards[2].getAttribute('aria-pressed')).toBe('true');
    expect(cards[0].getAttribute('aria-pressed')).toBe('false');
    const overdueRequest = fetcher.mock.calls.filter(([url]) => String(url).endsWith('/todos_query')).at(-1);
    expect(JSON.parse(String(overdueRequest?.[1]?.body))).toMatchObject({ overdueOnly: true, page: 1 });
    expect(container.textContent).not.toContain(futureTask.title);
    expect(container.querySelector('button[aria-label="查看详情"]')).toBeNull();

    const link = container.querySelector<HTMLAnchorElement>('tbody a');
    expect(link?.textContent).toBe(overdueTask.title);
    expect(link?.getAttribute('href')).toBe('/scenes/O08/objects/APPR-001');
    await act(async () => link?.click());
    expect(navigate).toHaveBeenCalledWith('/scenes/O08/objects/APPR-001');

    await act(async () => cards[1].click());
    expect(cards[1].getAttribute('aria-pressed')).toBe('true');
    const doneRequest = fetcher.mock.calls.find(([url]) => String(url).endsWith('/done_query'));
    expect(JSON.parse(String(doneRequest?.[1]?.body))).not.toHaveProperty('overdueOnly');
    expect(container.querySelector('tbody a')?.textContent).toBe(doneTask.title);
    expect(container.querySelector('tbody')?.textContent).toContain('已退回');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('adapts legacy approval and expense action contracts and validates through the read-only endpoint', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () =>
    json({
      id: 'APPR-004',
      status: 'submitted',
      businessVersion: 1,
      taskId: 'TODO-002',
      generation: 'g1',
      revision: 1
    })
  );
  const api = new DemoApi(fetcher);
  api.adoptSession(session);
  const service = new BusinessService(api);
  const args = {
    requestId: null,
    actorId: 'EMP-001',
    expectedVersion: null,
    title: '虚构申请',
    description: '演示',
    materialIds: ['APMAT-001'],
    idempotencyKey: 'stable-key'
  };
  expect(await service.action('office.approval.submit', args)).toEqual({
    requestId: 'APPR-004',
    taskId: 'TODO-002',
    status: 'submitted',
    businessVersion: 1
  });
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
    requestId: null,
    expectedVersion: 0,
    idempotencyKey: 'stable-key',
    expectedGeneration: 'g1'
  });
  await service.action('office.approval.submit', args, undefined, true);
  expect(fetcher.mock.calls[1][0]).toBe('/api/v1/business/approval_submit/validate');
  await service.action('office.expense.review', {
    expenseFormId: 'FORM-003',
    actorId: 'EMP-002',
    expectedVersion: 2,
    idempotencyKey: 'review',
    decision: 'approve',
    reason: ''
  });
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toMatchObject({ id: 'FORM-003', opinion: '同意' });
  fetcher.mockImplementation(async () =>
    json({
      items: [
        {
          id: 'TODO-001',
          title: '差旅待办',
          assigneeId: 'EMP-002',
          sourceType: 'travel',
          sourceId: 'FORM-001',
          dueAt: '2000-01-01T00:00:00Z',
          sourceVersion: 1,
          sourceStatus: 'submitted'
        },
        {
          id: 'TODO-002',
          title: '未来待办',
          assigneeId: 'EMP-002',
          sourceType: 'travel',
          sourceId: 'FORM-003',
          dueAt: '2100-01-01T00:00:00Z',
          sourceVersion: 1,
          sourceStatus: 'submitted'
        },
        {
          id: 'TODO-003',
          title: '报销待办',
          assigneeId: 'EMP-002',
          sourceType: 'expense',
          sourceId: 'FORM-004',
          dueAt: '2000-01-01T00:00:00Z',
          sourceVersion: 2,
          sourceStatus: 'submitted'
        }
      ]
    })
  );
  expect(await service.action('office.todo.query', { actorId: 'EMP-002' })).toMatchObject({
    items: [
      { todoId: 'TODO-001', sourceType: 'form', canComplete: true },
      { todoId: 'TODO-003', sourceType: 'form', canComplete: false }
    ]
  });
  api.blockStaleSession();
  await expect(service.call('approval_submit', args)).rejects.toMatchObject({ status: 409 });
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it.each([
  ['workflow-approver', '待我审批', 'submitted'],
  ['workflow-initiator', '待我办理', 'returned']
] as const)('links server approval titles to their detail routes for %s in StrictMode', async (role, view, status) => {
  const approval: ApprovalCenterRecord = {
    id: 'APPR-001',
    title: '服务端申请',
    description: '来自SQLite',
    kind: 'approval',
    applicantId: 'EMP-001',
    reviewerId: 'EMP-002',
    departmentId: 'DEP-001',
    materialIds: ['APMAT-001'],
    status,
    businessVersion: 1,
    currentTaskId: 'APPTODO-001',
    createdAt: '2026-09-20T01:00:00Z'
  };
  const page: BusinessPage<ApprovalCenterRecord> = {
    items: [
      approval,
      { ...approval, id: 'FORM-001', title: '差旅申请', kind: 'travel' },
      { ...approval, id: 'FORM-004', title: '费用报销', kind: 'expense' }
    ],
    total: 3,
    page: 1,
    pageSize: 20,
    generation: 'g1',
    revision: 0
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      String(url).includes('approval_center_query')
        ? json(page)
        : String(url).includes('approval_templates_list') || String(url).includes('approval_materials_list')
          ? json([])
          : json({ valid: true, fieldErrors: [] })
    );
  const api = new DemoApi(fetcher);
  const approvalSession: DemoSession = {
    ...session,
    employees: session.employees.map((employee) => employee.id === 'EMP-002'
      ? { ...employee, roles: [...employee.roles, role] }
      : employee)
  };
  api.adoptSession(approvalSession);
  const route = resolveRoute('/scenes/O08');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const previous = window.location.href;
  window.history.replaceState(null, '', '/scenes/O08');
  const navigate = vi.fn();
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <DemoSessionContext.Provider
            value={{ session: approvalSession, api, reset: async () => undefined, refresh: async () => undefined }}
          >
            <AppProviders exposeAwcp site={siteForRoute(route)} scopeKey={scopeKeyForRoute(route)}>
              <ServerBusinessPage scene="O08" navigate={navigate} />
            </AppProviders>
          </DemoSessionContext.Provider>
        </StrictMode>
      )
    );
    expect(container.querySelector('table')?.getAttribute('aria-label')).toBe(view);
    expect(container.textContent).toContain('共 3 条记录');
    expect(container.querySelectorAll('thead th')).toHaveLength(5);
    expect(container.querySelector('tbody button')).toBeNull();
    const links = [...container.querySelectorAll<HTMLAnchorElement>('tbody a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['服务端申请', '/scenes/O08/objects/APPR-001'],
      ['差旅申请', '/scenes/O09/objects/FORM-001'],
      ['费用报销', '/scenes/O09/objects/FORM-004']
    ]);
    await act(async () => links.forEach((link) => link.click()));
    expect(navigate.mock.calls).toEqual([
      ['/scenes/O08/objects/APPR-001'],
      ['/scenes/O09/objects/FORM-001'],
      ['/scenes/O09/objects/FORM-004']
    ]);
    const manual = window.awcp?.manual();
    if (!manual || !('sections' in manual)) throw new Error('manual missing');
    expect(manual.sections.map((section) => section.section).sort()).toEqual([
      'office.approval.approve',
      'office.approval.read',
      'office.approval.return',
      'office.approval.submit',
      'office.approval.withdraw'
    ]);
    expect(fetcher.mock.calls.every((call) => String(call[0]).includes('/api/v1/business/'))).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.history.replaceState(null, '', previous);
  }
});

it.each(['risk', 'procurement'])('submits valid %s fields with the selected reviewer', async (type) => {
  const templates = [
    {
      id: 'risk',
      name: '风险处置审批',
      category: '风险监控',
      description: '提交风险事项',
      fields: [
        { id: 'riskObject', label: '监控对象', type: 'text' },
        { id: 'riskLevel', label: '风险等级', type: 'select', options: ['低', '中', '高'] }
      ]
    },
    {
      id: 'procurement',
      name: '采购申请',
      category: '日常办公',
      description: '提交采购审批',
      fields: [
        { id: 'itemName', label: '采购内容', type: 'text' },
        { id: 'quantity', label: '采购数量', type: 'number' },
        { id: 'budget', label: '预算金额（元）', type: 'number' }
      ]
    },
    { id: 'investment', name: '投行项目立项', category: '投行项目', description: '提交项目', fields: [] },
    { id: 'institution', name: '机构服务申请', category: '机构服务', description: '提交服务', fields: [] },
    { id: 'suitability', name: '客户适当性审核', category: '客户适当性', description: '提交审核', fields: [] }
  ];
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const op = String(url);
    if (op.includes('approval_templates_list')) return json(templates);
    if (op.includes('approval_materials_list')) return json([{ id: 'APMAT-001', name: '业务事项说明' }]);
    if (op.includes('approval_submit'))
      return json({
        id: 'APPR-010',
        status: 'submitted',
        businessVersion: 1,
        taskId: 'TODO-010',
        generation: 'g1',
        revision: 1
      });
    return json({ items: [], total: 0, page: 1, pageSize: 20, generation: 'g1', revision: 0 });
  });
  const api = new DemoApi(fetcher);
  api.adoptSession(session);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const navigate = vi.fn();
  const render = (formType: string) =>
    root.render(
      <DemoSessionContext.Provider
        value={{ session, api, reset: async () => undefined, refresh: async () => undefined }}
      >
        <AppProviders site={siteForRoute(resolveRoute(`/scenes/O08/new/${type}`))} scopeKey="test.approval.new">
          <ServerBusinessPage scene="O08" formType={formType} navigate={navigate} />
        </AppProviders>
      </DemoSessionContext.Provider>
    );
  try {
    await act(async () => render('default'));
    for (const name of ['风险处置审批', '投行项目立项', '机构服务申请', '客户适当性审核'])
      expect(container.textContent).toContain(name);
    expect(container.textContent).not.toContain('数据分析');
    const choice = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(type === 'risk' ? '风险处置审批' : '采购申请')
    );
    if (!choice) throw new Error('Missing request choice');
    await act(async () => choice.click());
    expect(navigate).toHaveBeenCalledWith(`/scenes/O08/new/${type}`);
    await act(async () => render(type));
    const change = async (label: string, value: string) => {
      const control = [...container.querySelectorAll('label')]
        .find((element) => element.textContent?.trim().startsWith(label))
        ?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea');
      if (!control) throw new Error(`Missing ${label}`);
      await act(async () => {
        control.value = value;
        Simulate.change(control);
      });
    };
    if (type === 'procurement') {
      await change('采购内容', '办公鼠标');
      await change('预算金额', '99.50');
      await change('标题', '采购办公鼠标');
      await change('申请说明', '补充办公用品');
      const quantity = container.querySelector<HTMLInputElement>('input[type="number"]');
      if (!quantity) throw new Error('Missing quantity');
      for (const value of ['0', '-1', '1.5', '1.01', '1', '12']) {
        await change('采购数量', value);
        expect(quantity.checkValidity(), value).toBe(['1', '12'].includes(value));
      }
    } else {
      await change('监控对象', '华辰科技');
      await change('风险等级', '高');
      await change('标题', '持仓限额处置');
      await change('申请说明', '请审核处置方案');
    }
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!checkbox) throw new Error('Missing material');
    await act(async () => {
      checkbox.checked = true;
      Simulate.change(checkbox);
    });
    const form = container.querySelector('form');
    if (!form) throw new Error('Missing request form');
    expect(form.checkValidity()).toBe(true);
    await act(async () => form.requestSubmit());
    const call = fetcher.mock.calls.find(([url]) => String(url).includes('approval_submit'));
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      templateId: type,
      fields: type === 'risk'
        ? { riskObject: '华辰科技', riskLevel: '高' }
        : { itemName: '办公鼠标', quantity: '12', budget: '99.50' },
      reviewerId: 'EMP-002',
      materialIds: ['APMAT-001'],
      actorId: 'EMP-001'
    });
    expect(navigate).toHaveBeenLastCalledWith('/scenes/O08/objects/APPR-010');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
