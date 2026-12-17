import { Button, Switch } from 'antd';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ModelProofSettings } from '@app/api';
import { usePreferences } from '../../common/preferences/context';
import { useDemoSession } from '../hooks/useDemoSession';
import { ModelProofSettingsService } from '../service/modelProofSettings';
import styles from './ModelProofControls.module.css';

export function ModelProofControls() {
  const demo = useDemoSession();
  const api = demo?.session.mcpAvailable ? demo.api : undefined;
  const service = useMemo(() => api && new ModelProofSettingsService(api), [api]);
  const { t } = usePreferences();
  const id = useId();
  const [settings, setSettings] = useState<ModelProofSettings>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!service) return;
    let active = true;
    service
      .load()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {
        if (active) setError('无法读取模型校验设置，请重试。');
      });
    return () => {
      active = false;
    };
  }, [attempt, service]);

  if (!service) return null;
  const save = async () => {
    if (!settings || saving) return;
    setSaving(true);
    setError('');
    try {
      setSettings(await service.toggle(settings));
    } catch (failure) {
      // A lost response may follow a committed write. Read back before retry.
      setSettings(undefined);
      setError(failure instanceof Error ? failure.message : '无法保存模型校验设置，请重试。');
      setAttempt((n) => n + 1);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.controls}>
      {settings ? (
        <>
          <div className={styles.row}>
            <span>{t('MCP 模型校验')}</span>
            <Switch
              size="small"
              aria-label={t('MCP 模型校验')}
              aria-describedby={id}
              checked={settings.enabled}
              loading={saving}
              disabled={saving || (!settings.enabled && !settings.trustConfigured)}
              onChange={() => void save()}
            />
          </div>
          <div id={id}>
            {settings.enabled
              ? t('全站所有工具调用均须提供有效证明，且提供方与上游模型须在白名单内。')
              : t('全站工具调用跳过模型校验，仍需原有授权。')}{' '}
            {t('任何访客都能切换，下次调用生效。')}
          </div>
          {!settings.trustConfigured && (
            <div className={styles.warning} role="status">
              {t(settings.enabled ? '信任配置异常，当前拒绝所有工具调用。' : '模型证明信任配置缺失或无效，无法开启。')}
            </div>
          )}
        </>
      ) : (
        !error && <div role="status">{t('正在读取模型校验设置…')}</div>
      )}
      {error && (
        <div role="alert" className={styles.warning}>
          {t(error)}
          {!settings && (
            <Button
              size="small"
              onClick={() => {
                setError('');
                setAttempt(attempt + 1);
              }}
            >
              {t('重试')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
