import { PagePlaceholder } from '../components/PagePlaceholder';

export function RoutinesPage() {
  return (
    <PagePlaceholder
      title="每日固定项"
      description="独立分区：每天必做的打卡，不参与随机抽取、不占抽取名额。"
      items={[
        { code: 'FR-30', text: '与弹性任务库分开管理' },
        { code: 'FR-31', text: '不参与抽取，不占 2～3 条名额' },
        { code: 'FR-32', text: '每天自动出现在今日列表最前，勾完即消失' },
        { code: 'FR-33', text: '周期：每天 / 周一至周五 / 周六周日' },
        { code: 'FR-34', text: '调休可临时改当天周期（P1）' },
      ]}
    />
  );
}
