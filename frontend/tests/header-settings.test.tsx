import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { expect, it, vi } from 'vitest';
import { AwcpSettingsContext } from '../src/app/awcpSettingsContext';
import { RealtimeContext } from '../src/app/realtimeContext';
import { PreferencesProvider } from '../src/common/preferences/Preferences';
import { DemoRepository } from '../src/common/store/repository';
import { AppShell } from '../src/pc/components/AppShell';
import { AwcpSettingsService } from '../src/pc/service/awcpSettingsService';
import { RealtimeService } from '../src/pc/service/realtimeService';

it('keeps appearance controls direct and developer settings accessible from the header', async () => {
  const navigate = vi.fn();
  const refresh = vi.fn().mockResolvedValue(2);
  const realtime = new RealtimeService();
  const awcp = new AwcpSettingsService({
    awcpSettings: async () => ({ activeEnabled: false, version: 1 }),
    updateAwcpSettings: async () => ({ activeEnabled: true, version: 2 })
  });
  const getComputedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => getComputedStyle(element));
  realtime.observe('workbench', { resources: ['todos'], revision: 1, refresh });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <PreferencesProvider>
        <AwcpSettingsContext.Provider value={awcp}>
          <RealtimeContext.Provider value={realtime}>
            <AppShell repository={new DemoRepository()} navigate={navigate}>工作区</AppShell>
          </RealtimeContext.Provider>
        </AwcpSettingsContext.Provider>
      </PreferencesProvider>
    ));
    const navigation = container.querySelector<HTMLAnchorElement>('header a[aria-label="站内导航"]');
    expect(navigation?.title).toBe('站内导航');
    expect(navigation?.textContent).toBe('');
    await act(async () => navigation?.click());
    expect(navigate).toHaveBeenCalledWith('/navigation');

    const settings = container.querySelector<HTMLButtonElement>('header button[aria-label="开发设置"]');
    const panel = document.getElementById(settings?.getAttribute('aria-controls') ?? '');
    const language = container.querySelector<HTMLSelectElement>('header select[aria-label="界面语言"]');
    const theme = container.querySelector<HTMLButtonElement>('header button[aria-label="切换白天模式"]');
    if (!settings || !panel || !language || !theme) throw new Error('Missing header controls');
    expect(panel.hidden).toBe(true);
    expect(settings.title).toBe('开发设置');
    expect(panel.getAttribute('aria-label')).toBe('开发设置');
    expect(panel.contains(language)).toBe(false);
    expect(panel.contains(theme)).toBe(false);
    expect(theme.textContent).toBe('');
    expect(theme.title).toBe('切换白天模式');
    await act(async () => theme.click());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(theme.getAttribute('aria-label')).toBe('切换夜间模式');

    const changeLanguage = (value: string) => act(async () => {
      language.value = value;
      language.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await changeLanguage('en-US');
    expect(document.documentElement.lang).toBe('en-US');
    expect(language.getAttribute('aria-label')).toBe('Interface language');
    expect(theme.getAttribute('aria-label')).toBe('Switch to dark mode');
    expect(settings.getAttribute('aria-label')).toBe('Developer settings');
    expect(settings.title).toBe('Developer settings');
    expect(panel.getAttribute('aria-label')).toBe('Developer settings');
    await changeLanguage('zh-CN');

    await act(async () => realtime.receive({
      id: '2',
      workspaceId: 'demo',
      generation: 'one',
      revision: 2,
      type: 'business.changed',
      source: 'browser',
      resources: ['todos']
    }));
    expect(document.getElementById(settings.getAttribute('aria-describedby') ?? '')?.textContent).toBe('有新数据');

    await act(async () => settings.click());
    expect(settings.getAttribute('aria-expanded')).toBe('true');
    expect(panel.querySelector('[aria-label="主动提供 AWCP"]')).not.toBeNull();
    const sync = panel.querySelector<HTMLSelectElement>('select[aria-label="实时同步模式（仅本标签页）"]');
    expect(sync).not.toBeNull();
    expect(panel.querySelector('select[aria-label="界面语言"]')).toBeNull();
    const applyUpdate = [...panel.querySelectorAll('button')].find((button) => button.textContent === '有新数据');
    await act(async () => applyUpdate?.click());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(settings.hasAttribute('aria-describedby')).toBe(false);
    await act(async () => {
      sync?.focus();
      sync?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(settings);

    await act(async () => settings.click());
    await act(async () => container.querySelector('main')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    expect(panel.hidden).toBe(true);

    const account = container.querySelector<HTMLButtonElement>('button[aria-label="打开账户菜单"]');
    await act(async () => account?.click());
    const menu = document.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).not.toMatch(/切换(?:白天|夜间)模式/);
    await act(async () => account?.click());

    await act(async () => settings.click());
    await act(async () => panel.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.click());
    expect(panel.hidden).toBe(true);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('MCP 连接');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    realtime.dispose();
    localStorage.removeItem('awcp.preferences.v1');
    delete document.documentElement.dataset.theme;
    document.documentElement.removeAttribute('lang');
    document.documentElement.style.removeProperty('color-scheme');
    vi.restoreAllMocks();
  }
});
