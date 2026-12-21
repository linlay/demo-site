import type { DemoSession } from '@app/api';
import { getDesktopBrand } from './desktopBrand';

export function getDesktopMcpLink(
  session: Pick<DemoSession, 'desktopBrand' | 'desktopMcpOneIdUrl' | 'mcpAvailable' | 'mcpConnectUrl'> | undefined,
  modelProof = false
) {
  const brand = getDesktopBrand(session?.desktopBrand);
  const oneIdUrl = session?.desktopMcpOneIdUrl;
  const target = oneIdUrl ?? getMcpConnection(session)?.serverUrl;
  if (!target || /[\s\\?#]/.test(target) || !/^https?:\/\/[^/@?#]+(\/|$)/i.test(target)) return null;
  try {
    const url = new URL(target);
    if (url.username || url.password || url.href.length > 8192) return null;
    if (oneIdUrl && (url.protocol !== 'https:' || url.port)) return null;
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null;
    // Desktop expects an unnamed, percent-encoded first parameter.
    const mode = oneIdUrl ? 'oneid' : 'mcp';
    const href = `${brand.scheme}://use/mcp?${encodeURIComponent(target)}&authMode=${mode}${modelProof ? '&modelProof=true' : ''}`;
    return href.length <= 16384 ? { brand, href, oneIdUrl } : null;
  } catch {
    return null;
  }
}

export function getMcpConnection(session: Pick<DemoSession, 'mcpAvailable' | 'mcpConnectUrl'> | undefined) {
  if (!session?.mcpAvailable || !session.mcpConnectUrl) return null;
  try {
    const connect = new URL(session.mcpConnectUrl);
    if (
      !['http:', 'https:'].includes(connect.protocol) ||
      connect.username ||
      connect.password ||
      connect.search ||
      connect.hash ||
      connect.pathname !== '/api/v1/mcp/connect'
    )
      return null;
    // The backend requires AWCP_MCP_PUBLIC_URL to use the exact /mcp path.
    return {
      connectUrl: connect.href,
      serverUrl: new URL('/mcp', connect).href,
      resourceMetadataUrl: new URL('/.well-known/oauth-protected-resource/mcp', connect).href,
      authorizationMetadataUrl: new URL('/.well-known/oauth-authorization-server', connect).href
    };
  } catch {
    return null;
  }
}
