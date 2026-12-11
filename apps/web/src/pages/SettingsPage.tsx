import { PagePlaceholder } from '../components/PagePlaceholder';

export function SettingsPage() {
  return (
    <PagePlaceholder
      title="设置"
      description="抽取口径、日类型与忙碌时段、回顾节点。"
      items={[
        { code: 'FR-15', text: '抽取粒度偏好：啃大块（主任务）/ 清小件（子任务）' },
        { code: 'FR-16', text: '上班日 / 周末的标签比例（P1）' },
        { code: 'FR-40', text: '把当天标记为上班日 / 周末' },
        { code: 'FR-41', text: '填入忙碌时段，该时段不抽任务' },
        { code: 'FR-50', text: '回顾节点 9:00 / 14:00 / 17:00 / 22:00（P1）' },
        { code: 'FR-110', text: '单用户本地数据，无需登录' },
      ]}
    />
  );
}
