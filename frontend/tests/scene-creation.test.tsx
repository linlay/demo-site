import { createRoot } from 'react-dom/client';
import { act, Simulate } from 'react-dom/test-utils';
import { expect, it } from 'vitest';
import { App } from '../src/app/App';
import { DemoRepository } from '../src/common/store/repository';
import { createItem } from '../src/pc/service/sceneCreation';

it.each([
  ['S01', 'client', 'CLI'],
  ['S02', 'research', 'REPORT'],
  ['S03', 'project', 'IBP'],
  ['S04', 'alert', 'RALT'],
  ['S05', 'need', 'SNEED'],
  ['O06', 'document', 'DOC'],
  ['O07', 'row', 'SROW']
])('creates a %s item, opens it and retains it alongside existing items', async (scene, type, prefix) => {
  const priorUrl = location.href;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const base = '/scenes/' + scene;
  const find = (selector: string) => {
    const item = container.querySelector<HTMLElement>(selector);
    if (!item) throw new Error('Missing ' + selector + ' ' + container.textContent?.slice(-220));
    return item;
  };
  try {
    window.history.replaceState(null, '', base);
    await act(async () => root.render(<App />));
    await act(async () => {
      await import('../src/pc/pages/BusinessScenePage');
    });
    const existing = find('a[href^="' + base + '/objects/"]').getAttribute('href');
    await act(async () => find('a[href="' + base + '/new/' + type + '"]').click());
    await act(async () => {
      await Promise.all([import('../src/pc/pages/S02ResearchNewPage'), import('../src/pc/pages/S03IbProjectNewPage')]);
    });
    const form = find('[aria-label$="表单"]');
    const name = '虚构新增事项' + scene;
    for (const control of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input,select,textarea'
    )) {
      await act(async () => {
        if (control instanceof HTMLSelectElement) control.selectedIndex = control.value ? 0 : 1;
        else control.value = control.type === 'number' ? '88' : name;
        Simulate.change(control);
      });
    }
    await act(async () => form.querySelector('button')?.click());
    await act(async () => {
      await Promise.all([
        import('../src/pc/pages/S01ClientPage'),
        import('../src/pc/pages/S02ResearchPage'),
        import('../src/pc/pages/S03IbProjectPage'),
        import('../src/pc/pages/S04RiskPage'),
        import('../src/pc/pages/S05InstitutionPage'),
        import('../src/pc/pages/O06DocumentPage'),
        import('../src/pc/pages/O07SheetPage')
      ]);
    });
    const detail = location.pathname;
    expect(detail, container.textContent?.slice(-240)).toMatch(
      new RegExp('^' + base + '/objects/' + prefix + '-[0-9]+$')
    );
    expect(container.textContent).toContain(name);
    await act(async () => root.render(null));
    window.history.replaceState(null, '', base);
    await act(async () => root.render(<App />));
    expect(find('a[href="' + detail + '"]').textContent).toContain(name);
    expect(find('a[href="' + existing + '"]')).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    window.history.replaceState(null, '', priorUrl);
  }
});

it('rejects unauthorized and invalid rows and replays valid creation once', () => {
  const repository = new DemoRepository({ workflowProfile: 'coarse-roles' });
  const row = {
    actorId: 'EMP-001',
    title: '虚构费用',
    departmentId: 'DEP-001',
    amountCents: 0,
    idempotencyKey: 'row-test'
  };
  const before = repository.snapshot().sheetRows.length;
  expect(() => createItem(repository, 'O07', { ...row, actorId: 'EMP-002' })).toThrow();
  expect(() => createItem(repository, 'O07', { ...row, amountCents: 1.5 })).toThrow();
  const result = createItem(repository, 'O07', row);
  expect(createItem(repository, 'O07', row)).toEqual(result);
  expect(() => createItem(repository, 'O07', { ...row, title: '其他' })).toThrow();
  expect(repository.snapshot().sheetRows).toHaveLength(before + 1);
});

it('matches the project risk rule to its source, threshold and demo evidence', () => {
  const repository = new DemoRepository({ workflowProfile: 'coarse-roles' });
  const alert = {
    actorId: 'EMP-001',
    title: '虚构项目指标预警',
    ruleId: 'RRULE-002',
    sourceId: 'IBP-001',
    observedValue: 82,
    idempotencyKey: 'alert-test'
  };
  expect(() => createItem(repository, 'S04', { ...alert, sourceId: 'CLI-001' })).toThrow();
  expect(() => createItem(repository, 'S04', { ...alert, observedValue: 79 })).toThrow();
  const { id } = createItem(repository, 'S04', alert);
  const state = repository.snapshot();
  expect(state.riskAlerts.find((a) => a.id === id)).toMatchObject({
    sourceType: 'ib-project',
    sourceId: 'IBP-001',
    observedValue: 82
  });
  expect(state.riskEvidence.filter((e) => e.alertId === id).map((e) => e.kind)).toEqual([
    'project-metric',
    'review-note'
  ]);
});

it('restricts new service needs to the assigned salesperson and approved materials', () => {
  const repository = new DemoRepository({ workflowProfile: 'coarse-roles' });
  const need = {
    actorId: 'EMP-001',
    title: '虚构路演',
    institutionId: 'INST-001',
    materialId: 'SMAT-001',
    idempotencyKey: 'need-test'
  };
  expect(() => createItem(repository, 'S05', { ...need, actorId: 'EMP-003' })).toThrow();
  expect(() => createItem(repository, 'S05', { ...need, materialId: 'SMAT-002' })).toThrow();
  expect(() => createItem(repository, 'S05', { ...need, materialId: 'SMAT-003' })).toThrow();
  expect(createItem(repository, 'S05', need).status).toBe('new');
});
