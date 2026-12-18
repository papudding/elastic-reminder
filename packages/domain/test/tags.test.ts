import { describe, expect, it } from 'vitest';
import {
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
  normalizeTag,
  normalizeTags,
  tagLabel,
  tagsInputSchema,
} from '../src/model/tags.js';
import { createTaskInputSchema, taskSchema } from '../src/model/task.js';
import { makeTask } from './helpers.js';

describe('normalizeTag', () => {
  it('去掉空白与开头的 #，空白折叠', () => {
    expect(normalizeTag('  # 深度学习  ')).toBe('深度学习');
    expect(normalizeTag('深度   学习')).toBe('深度 学习');
  });

  it('工作 / 个人落到系统标签 key，大小写不敏感', () => {
    expect(normalizeTag('工作')).toBe('work');
    expect(normalizeTag('Personal')).toBe('personal');
    expect(normalizeTag('#WORK')).toBe('work');
  });

  it('空标签返回 null', () => {
    expect(normalizeTag('   ')).toBeNull();
    expect(normalizeTag('#')).toBeNull();
  });
});

describe('normalizeTags', () => {
  it('去重且保留第一次出现的写法与顺序', () => {
    expect(normalizeTags(['学习', '#学习', 'Study', 'study', '工作'])).toEqual(['学习', 'Study', 'work']);
  });

  it('可重复执行，结果不变', () => {
    const once = normalizeTags(['学习', '工作']);
    expect(normalizeTags(once)).toEqual(once);
  });
});

describe('tagLabel', () => {
  it('系统标签显示中文，自定义标签原样', () => {
    expect(tagLabel('work')).toBe('工作');
    expect(tagLabel('personal')).toBe('个人');
    expect(tagLabel('学习')).toBe('学习');
  });
});

describe('tagsInputSchema', () => {
  it('先去重再卡数量', () => {
    expect(tagsInputSchema.parse(['学习', '#学习', '工作'])).toEqual(['学习', 'work']);
  });

  it('最多 10 个标签', () => {
    const tags = Array.from({ length: TAG_MAX_COUNT + 1 }, (_, index) => `标签${index}`);
    const result = tagsInputSchema.safeParse(tags);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(`最多 ${TAG_MAX_COUNT} 个标签`);
    }
  });

  it('单个标签最多 20 字', () => {
    const result = tagsInputSchema.safeParse(['x'.repeat(TAG_MAX_LENGTH + 1)]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(`标签最多 ${TAG_MAX_LENGTH} 字`);
    }
  });
});

describe('taskSchema 读旧数据', () => {
  it('不因为标签超过 10 个或重复而读不出来', () => {
    const tags = Array.from({ length: 12 }, (_, index) => `标签${index}`).concat(['标签0']);
    const parsed = taskSchema.parse(makeTask({ tags }));
    expect(parsed.tags).toHaveLength(12);
  });
});

describe('createTaskInputSchema', () => {
  it('创建时规范化标签', () => {
    const input = createTaskInputSchema.parse({
      title: '写周报',
      kind: 'flexible',
      tags: ['#工作', 'work', 'Study', 'study'],
    });
    expect(input.tags).toEqual(['work', 'Study']);
  });
});
