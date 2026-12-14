import { ApiError, type DemoApi, type ModelProofSettings } from '@app/api';

export class ModelProofSettingsService {
  constructor(private readonly api: Pick<DemoApi, 'modelProofSettings' | 'updateModelProofSettings'>) {}

  async load(): Promise<ModelProofSettings> {
    return this.validate(await this.api.modelProofSettings());
  }

  async toggle(current: ModelProofSettings, adminKey: string): Promise<ModelProofSettings> {
    try {
      return this.validate(await this.api.updateModelProofSettings(!current.enabled, current.version, adminKey));
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new Error('无法保存模型校验设置，请重试。');
    }
  }

  private validate(value: ModelProofSettings): ModelProofSettings {
    if (
      !value ||
      typeof value.enabled !== 'boolean' ||
      typeof value.trustConfigured !== 'boolean' ||
      typeof value.adminConfigured !== 'boolean' ||
      !Number.isSafeInteger(value.version) ||
      value.version < 1
    ) {
      throw new Error('无法读取模型校验设置，请重试。');
    }
    return value;
  }
}
