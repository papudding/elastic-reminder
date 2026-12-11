import { PagePlaceholder } from '../components/PagePlaceholder';

export function PoolPage() {
  return (
    <PagePlaceholder
      title="任务库"
      description="弹性任务池：所有想做但不必今天做的事，抽取的唯一来源。"
      items={[
        { code: 'FR-01', text: '主任务新增、编辑、删除、归档' },
        { code: 'FR-02', text: '主任务拆子任务，子任务单独勾选' },
        { code: 'FR-03', text: '记录进度，做到一半按当前进度保存' },
        { code: 'FR-04', text: '标签（工作 / 个人）与轻重标记' },
        { code: 'FR-06', text: '按标签、状态筛选（P1）' },
        { code: 'FR-92', text: '底部悬浮按钮随手丢新任务' },
      ]}
    />
  );
}
