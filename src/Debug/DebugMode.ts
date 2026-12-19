/**
 * 개발자 모드 판정.
 * 일반 플레이어 화면에는 디버그 단축키·안내·오버레이를 절대 노출하지 않는다.
 * 개발/검증 세션은 주소 뒤에 `?debug=1`을 붙여 디버그 단축키와 토스트를 켠다.
 */
export function isDebugMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('debug') === '1';
  } catch {
    return false;
  }
}
