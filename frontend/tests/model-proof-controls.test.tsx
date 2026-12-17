import { DemoApi, type ModelProofSettings } from '@app/api';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { DemoSessionContext, type DemoSessionContextValue } from '../src/app/demoSessionContext';
import { HeaderSettings } from '../src/pc/components/HeaderSettings';

const session: DemoSessionContextValue['session'] = {
  id: 'demo',
  generation: 'one',
  seed: 1,
  datasetVersion: 'v1',
  profile: 'acceptance',
  simulatedAt: '2026-10-03',
  expiresAt: '2026-10-04',
  employees: [],
  departments: [],
  recordCount: 48,
  mcpAvailable: true
};
const initial = { enabled: false, version: 1, trustConfigured: true };
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const click = async (selector: string) => {
  const el = container.querySelector<HTMLButtonElement>(selector);
  if (!el) throw new Error(selector);
  await act(async () => el.click());
};
const trigger = '[aria-label="开发设置"]';
const toggle = 'button[aria-label="MCP 模型校验"]';
const checked = () => container.querySelector(toggle)?.getAttribute('aria-checked');

async function open(initialValue: ModelProofSettings, conflict = false) {
  let value = initialValue;
  const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      value = { ...value, enabled: !value.enabled, version: value.version + 1 };
      if (conflict)
        return Response.json(
          { code: 'model-proof.conflict', message: '模型校验设置已变化，请确认最新状态后重试。' },
          { status: 409 }
        );
    }
    return Response.json(value);
  });
  const api = new DemoApi(fetcher);
  api.adoptSession(session);
  const context = { api, session, reset: async () => undefined, refresh: async () => undefined };
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <DemoSessionContext.Provider value={context}>
        <HeaderSettings />
      </DemoSessionContext.Provider>
    )
  );
  await click(trigger);
  return fetcher;
}

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('saves with one click and reloads the site setting on each open', async () => {
  const fetcher = await open(initial);
  expect(checked()).toBe('false');
  expect(container.textContent).toContain('全站工具调用跳过模型校验');
  await click(toggle);
  expect(container.querySelector('input[type=password]')).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(checked()).toBe('true');
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/v1/settings/mcp-model-proof',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'X-Demo-Generation': 'one' }),
      body: JSON.stringify({ enabled: true, expectedVersion: 1 })
    })
  );
  await click(trigger);
  await click(trigger);
  expect(checked()).toBe('true');
  await click(toggle);
  expect(checked()).toBe('false');
  expect(fetcher.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ enabled: false, expectedVersion: 2 }));
});

it('reports missing trust and prevents enabling', async () => {
  await open({ ...initial, trustConfigured: false });
  expect(container.textContent).toContain('无法开启');
  expect(container.querySelector<HTMLButtonElement>(toggle)?.disabled).toBe(true);
});

it('allows disabling when trust is lost and warns that tools are blocked', async () => {
  await open({ ...initial, trustConfigured: false, enabled: true });
  expect(container.textContent).toContain('拒绝所有工具调用');
  await click(toggle);
  expect(checked()).toBe('false');
  expect(container.querySelector<HTMLButtonElement>(toggle)?.disabled).toBe(true);
});

it('reads back the latest settings on conflict', async () => {
  const fetcher = await open(initial, true);
  await click(toggle);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(checked()).toBe('true');
  expect(container.querySelector('[role=alert]')?.textContent).toContain('已变化');
});
