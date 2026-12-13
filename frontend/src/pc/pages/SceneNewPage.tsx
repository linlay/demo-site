import { useState } from 'react';
import type { JsonObject } from '@app/awcp';
import { useWorkflowAction } from '../../app/useWorkflowAction';
import { useCurrentActor } from '../../app/currentUserContext';
import { completed, describeAction } from '../../common/awcp/contracts';
import type { DemoRepository } from '../../common/store/repository';
import { creation, creationFields, createItem, validateCreation, type CreationScene } from '../service/sceneCreation';

export default function SceneNewPage({ scene, repository }: { scene: CreationScene; repository: DemoRepository }) {
  const actorId = useCurrentActor('EMP-001');
  const [values, setValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const state = repository.snapshot();
  const fields = creationFields(scene, state, actorId, values);
  const exampleFields = creationFields(scene, state, actorId, {});
  const config = creation[scene];
  const properties: JsonObject = {
    actorId: { type: 'string', pattern: '^EMP-[0-9]{3}$' },
    idempotencyKey: { type: 'string', pattern: '^[A-Za-z0-9_.:-]{1,128}$' }
  };
  const example: JsonObject = { actorId, idempotencyKey: scene + '-create-example' };
  const input: JsonObject = { actorId };
  for (const field of fields) {
    const { key, label, minimum, maximum, options, maxLength } = field;
    properties[key] =
      minimum !== undefined
        ? {
            type: 'integer',
            description: label,
            minimum: scene === 'S04' ? 0 : minimum,
            maximum: maximum ?? Number.MAX_SAFE_INTEGER
          }
        : {
            type: 'string',
            description: label,
            minLength: 1,
            maxLength: maxLength ?? 80,
            ...(options && key !== 'sourceId' ? { enum: options.map((o) => o.id) } : {})
          };

    const value = values[key] ?? options?.[0]?.id ?? '';
    input[key] = minimum !== undefined && value !== '' ? Number(value) : value;
  }
  for (const field of exampleFields) {
    example[field.key] = field.options?.[0]?.id ?? field.minimum ?? '虚构' + field.label;
  }
  const missing = fields.find((f) => f.options?.length === 0);
  useWorkflowAction(
    missing
      ? null
      : {
          action: config.action,
          title: config.label,
          description: describeAction({
            purpose: config.label,
            prerequisites: '当前账户有发起权限，仅填写虚构数据。',
            parameters: fields.map((f) => f.key + '（' + f.label + '）').join('、') + '，以及 actorId 和幂等键。',
            effects: '保存到当前浏览器演示空间并打开详情。',
            result: '返回事项 ID、状态和版本。',
            failures: '权限、字段或幂等键无效时不写入。'
          }),
          inputSchema: { type: 'object', additionalProperties: false, properties, required: Object.keys(properties) },
          examples: [example],
          validate: (args) => validateCreation(repository.snapshot(), scene, args),
          invoke: (args) => completed(createItem(repository, scene, args))
        }
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        try {
          createItem(repository, scene, { ...input, idempotencyKey: crypto.randomUUID() });
        } catch (error) {
          setMessage(error instanceof Error ? error.message : '创建失败。');
        }
      }}
      aria-label={config.label + '表单'}
    >
      {fields.map((field) => {
        const { key, options, minimum, maximum, maxLength } = field;
        const props = {
          required: true,
          value: values[key] ?? options?.[0]?.id ?? '',
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
            const next = { ...values, [key]: event.target.value };
            if (key === 'ruleId') {
              delete next.sourceId;
              delete next.observedValue;
            }
            if (key === 'institutionId') delete next.materialId;
            setValues(next);
            setMessage('');
          }
        };
        return (
          <label key={key}>
            {field.label}
            {options ? (
              <select {...props}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}（{o.id}）
                  </option>
                ))}
              </select>
            ) : key === 'content' ? (
              <textarea {...props} rows={5} maxLength={maxLength} />
            ) : (
              <input
                {...props}
                type={minimum === undefined ? 'text' : 'number'}
                min={minimum}
                max={maximum}
                step={minimum === undefined ? undefined : 1}
                maxLength={maxLength}
              />
            )}
          </label>
        );
      })}
      {scene === 'S04' && <p>创建后将按所选规则附上虚构的演示证据，供调查时选用。</p>}
      {missing && <p role="alert">暂无可用的{missing.label}。</p>}
      {message && <p role="alert">{message}</p>}
      <button type="submit" disabled={!!missing}>
        创建并查看详情
      </button>
    </form>
  );
}
