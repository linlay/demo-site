import { DemoApi } from '@app/api';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DemoSessionContext, type DemoSessionContextValue } from '../src/app/demoSessionContext';
import { DesktopChatLink } from '../src/pc/components/DesktopChatLink';
import { McpConnection } from '../src/pc/components/McpConnection';
import { getDesktopMcpLink, getMcpConnection } from '../src/pc/service/mcpConnection';

const context: DemoSessionContextValue = {
  session: {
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
    mcpAvailable: true,
    mcpConnectUrl: 'https://demo.example:8443/api/v1/mcp/connect'
  },
  api: new DemoApi(),
  reset: async () => undefined,
  refresh: async () => undefined
};
const container = document.createElement('div');
let root: ReturnType<typeof createRoot> | undefined;
const getComputedStyle = window.getComputedStyle.bind(window);

beforeEach(() => {
  vi.spyOn(context.api, 'modelProofSettings').mockResolvedValue({ enabled: false, trustConfigured: true, version: 1 });
  // jsdom does not implement pseudo-element styles used by the modal's scrollbar measurement.
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => getComputedStyle(element));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openConnection(value: DemoSessionContextValue | null = context) {
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <DemoSessionContext.Provider value={value}>
        <DesktopChatLink pageUrl="https://demo.example/scenes/O08" />
        <McpConnection />
      </DemoSessionContext.Provider>
    )
  );
  await act(async () => container.querySelector('button')?.click());
}

it('uses the configured backend origin for the MCP and OAuth discovery addresses', () => {
  expect(getMcpConnection(context.session)).toEqual({
    connectUrl: 'https://demo.example:8443/api/v1/mcp/connect',
    serverUrl: 'https://demo.example:8443/mcp',
    resourceMetadataUrl: 'https://demo.example:8443/.well-known/oauth-protected-resource/mcp',
    authorizationMetadataUrl: 'https://demo.example:8443/.well-known/oauth-authorization-server'
  });
  for (const mcpConnectUrl of [
    'javascript:alert(1)',
    'https://user:pass@demo.example/api/v1/mcp/connect',
    '/api/v1/mcp/connect',
    'https://demo.example/other',
    'https://demo.example/api/v1/mcp/connect?token=secret'
  ]) {
    expect(getMcpConnection({ mcpAvailable: true, mcpConnectUrl })).toBeNull();
  }
  expect(getMcpConnection({ ...context.session, mcpAvailable: false })).toBeNull();
  expect(getMcpConnection(undefined)).toBeNull();
});

it('imports the OAuth service directly and can request proof without changing site policy', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  await openConnection();
  const link = document.querySelector<HTMLAnchorElement>('[role="dialog"] a[href^="cutej:"]');
  const href = 'cutej://use/mcp?https%3A%2F%2Fdemo.example%3A8443%2Fmcp&authMode=mcp';
  expect(link?.getAttribute('href')).toBe(href);
  expect(link?.textContent).toBe('用 CuteJ 连接');
  const toggle = document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]');
  await act(async () => toggle?.click());
  expect(link?.getAttribute('href')).toBe(href + '&modelProof=true');
  await act(async () => toggle?.click());
  expect(link?.getAttribute('href')).toBe(href);
  link?.addEventListener('click', (event) => event.preventDefault());
  await act(async () => link?.click());
  expect(writeText).not.toHaveBeenCalled();
});

it('includes proof for a site requiring verification, including local OAuth', async () => {
  vi.mocked(context.api.modelProofSettings).mockResolvedValue({ enabled: true, version: 2, trustConfigured: true });
  const mcpConnectUrl = 'http://127.0.0.1:2181/api/v1/mcp/connect';
  await openConnection({ ...context, session: { ...context.session, mcpConnectUrl } });
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.querySelector('a[href^="cutej:"]')?.getAttribute('href')).toBe(
    'cutej://use/mcp?http%3A%2F%2F127.0.0.1%3A2181%2Fmcp&authMode=mcp&modelProof=true'
  );
  const toggle = dialog?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  expect(toggle?.checked).toBe(true);
  expect(toggle?.disabled).toBe(true);
});

it('keeps manual access without guessing whether a proof is required when the lookup fails', async () => {
  vi.mocked(context.api.modelProofSettings).mockRejectedValue(new Error('offline'));
  await openConnection();
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.querySelector('a[href^="cutej:"]')).toBeNull();
  expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('无法读取模型校验设置');
  expect(dialog?.querySelector('#mcp-server-url')).not.toBeNull();
});

it.each([
  ['cutej', 'CuteJ'],
  ['zenmind', 'ZenMind']
] as const)('uses the same %s brand for chat and the configured OneID link', async (desktopBrand, name) => {
  const writeText = vi.fn();
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const desktopMcpOneIdUrl = 'https://gateway.example/team/mcp';
  await openConnection({ ...context, session: { ...context.session, desktopBrand, desktopMcpOneIdUrl } });
  const chat = container.querySelector(`a[href^="${desktopBrand}://chat?"]`);
  const link = document.querySelector<HTMLAnchorElement>('[role="dialog"] a[href*="://use/mcp?"]');
  expect(link?.textContent).toBe(`用 ${name} 连接`);
  expect(link?.getAttribute('href')).toBe(
    `${desktopBrand}://use/mcp?https%3A%2F%2Fgateway.example%2Fteam%2Fmcp&authMode=oneid`
  );
  expect(link?.querySelector('img')?.src).toBe(chat?.querySelector('img')?.src);
  expect(document.getElementById('mcp-desktop-hint')?.textContent).toContain(desktopMcpOneIdUrl);
  expect(document.querySelector<HTMLInputElement>('#mcp-server-url')?.value).toBe('https://demo.example:8443/mcp');
  link?.addEventListener('click', (event) => event.preventDefault());
  await act(async () => link?.click());
  expect(writeText).not.toHaveBeenCalled();
});

it('rejects unsafe OneID addresses and non-local HTTP OAuth', () => {
  for (const desktopMcpOneIdUrl of [
    'http://localhost/mcp',
    'https://demo.example:8443/mcp',
    'https://user:pass@demo.example/mcp',
    'https://demo.example/mcp?token=secret',
    'https://demo.example/mcp#fragment'
  ]) {
    expect(getDesktopMcpLink({ ...context.session, desktopBrand: 'zenmind', desktopMcpOneIdUrl })).toBeNull();
  }
  expect(getDesktopMcpLink({ mcpAvailable: true, mcpConnectUrl: 'http://demo.example/api/v1/mcp/connect' })).toBeNull();
});

it('shows both connection methods, opens login separately, and copies only the server URL', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  await openConnection();
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain('OAuth 授权');
  expect(dialog?.textContent).toContain('Authorization: Bearer <Access Token>');
  const login = dialog?.querySelector<HTMLAnchorElement>('a[href$="/api/v1/mcp/connect"]');
  expect(login?.href).toBe(context.session.mcpConnectUrl);
  expect(login?.target).toBe('_blank');
  expect(login?.rel).toContain('noopener');
  const copy = Array.from(dialog?.querySelectorAll('button') ?? []).find((button) =>
    button.textContent?.includes('复制地址')
  );
  await act(async () => copy?.click());
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith('https://demo.example:8443/mcp');
  expect(dialog?.querySelector('[role="status"]')?.textContent).toBe('地址已复制');
});

it('selects the URL for manual copy when clipboard access fails', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } });
  await openConnection();
  const dialog = document.querySelector('[role="dialog"]');
  const copy = Array.from(dialog?.querySelectorAll('button') ?? []).find((button) =>
    button.textContent?.includes('复制地址')
  );
  await act(async () => copy?.click());
  const input = dialog?.querySelector<HTMLInputElement>('input');
  expect(document.activeElement).toBe(input);
  expect(input?.selectionStart).toBe(0);
  expect(input?.selectionEnd).toBe(input?.value.length);
  expect(dialog?.textContent).toContain('自动复制失败，请手动复制地址。');
});

it.each([null, { ...context, session: { ...context.session, mcpAvailable: false } }])(
  'does not invent a connection address when the service is unavailable',
  async (value) => {
    await openConnection(value);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.querySelector('input')).toBeNull();
    expect(dialog?.querySelector('a')).toBeNull();
    expect(dialog?.textContent).toContain(value ? '当前服务未启用 MCP。' : '暂时无法获取 MCP 连接信息');
  }
);
