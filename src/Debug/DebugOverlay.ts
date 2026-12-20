import type { VerificationReport } from './VerifierKit.ts';

/** 검증 결과를 화면 구석에 보여 주는 개발용 오버레이 (게임 UI 아님). `~` 키로 접고 편다. */
export function showVerifierOverlay(report: VerificationReport): HTMLElement {
  const panel = document.createElement('pre');
  panel.id = 'verifier-overlay';
  panel.textContent = report.text;
  Object.assign(panel.style, {
    position: 'fixed',
    top: '12px',
    left: '12px',
    maxWidth: 'min(860px, calc(100vw - 24px))',
    maxHeight: 'calc(100vh - 24px)',
    overflow: 'auto',
    margin: '0',
    padding: '12px 14px',
    font: '12px/1.45 Consolas, "D2Coding", monospace',
    color: '#F0F8FF',
    background: 'rgba(43, 47, 54, 0.92)',
    border: `2px solid ${report.pass ? '#00E5FF' : '#FF4D1A'}`,
    borderRadius: '6px',
    whiteSpace: 'pre-wrap',
    zIndex: '10',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(panel);
  window.addEventListener('keydown', (event) => {
    if (event.key === '`' || event.key === '~') panel.style.display = panel.style.display === 'none' ? '' : 'none';
  });
  return panel;
}
