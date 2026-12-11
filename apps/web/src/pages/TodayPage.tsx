import { PagePlaceholder } from '../components/PagePlaceholder';

export function TodayPage() {
  return (
    <PagePlaceholder
      title="今日"
      description="首页单列卡片：固定项置顶，下面是抽出来的弹性任务。"
      items={[
        { code: 'FR-20', text: '今日列表展示固定项 + 弹性任务，固定项置顶' },
        { code: 'FR-21', text: '回顾节点或「今日完成」时，未做完的连同进度自动回库' },
        { code: 'FR-22', text: '手动「放回库里」入口' },
        { code: 'FR-23', text: '勾子任务即回写主任务进度' },
        { code: 'FR-24', text: '彻底完成的任务归档，不再进抽取池' },
        { code: 'FR-25', text: '删除、清空进度等关键动作二次确认' },
        { code: 'FR-90', text: '打开即可操作的单列卡片' },
        { code: 'FR-91', text: '卡片内改进度、勾子任务，下滑换一条' },
        { code: 'FR-93', text: '「去库里抽新的」入口' },
      ]}
    />
  );
}
