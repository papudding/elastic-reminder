import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/global.css';
import './styles/desktop.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('缺少 #root 节点');
}

// 旧版本把数据存在浏览器 IndexedDB；现在只认服务端，顺手把这个库删掉，别再占空间。
try {
  indexedDB.deleteDatabase('elastic-reminder');
} catch {
  // 隐私模式下 indexedDB 可能不可用，忽略即可。
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
