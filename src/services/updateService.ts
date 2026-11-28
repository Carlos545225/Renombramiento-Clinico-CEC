/**
 * ============================================================================
 * SERVICIO DE CONTROL DE VERSIONES Y AUTO-ACTUALIZACIÓN (.EXE + GITHUB RELEASES)
 * ============================================================================
 * Consulta en GitHub Releases si existe una versión superior del aplicativo y
 * coordina la descarga verificada (SHA-256) + reemplazo automático del .exe.
 */

declare const __APP_VERSION__: string;

export const VERSION_ACTUAL_APP: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
    ? __APP_VERSION__
    : '1.0.0';

export const GITHUB_REPO_SLUG = 'Carlos545225/Renombramiento-Clinico-CEC';

export interface EstadoActualizacionApp {
  ok: boolean;
  isExe: boolean;
  justUpdated?: boolean;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  assetName?: string;
  assetSize?: number;
  sha256?: string;
  repoUrl?: string;
  error?: string;
}

function compararVersionesSemanticas(a: string, b: string): number {
  const pa = (a || '')
    .replace(/^[vV]/, '')
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = (b || '')
    .replace(/^[vV]/, '')
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na !== nb) return na > nb ? 1 : -1;
  }
  return 0;
}

export async function consultarActualizacionDisponible(): Promise<EstadoActualizacionApp> {
  const repoUrl = `https://github.com/${GITHUB_REPO_SLUG}`;

  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    try {
      const resp = await fetch('./__cec_fs/check-update', { cache: 'no-store' });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        const data = (await resp.json()) as EstadoActualizacionApp;
        return {
          ...data,
          currentVersion: data.currentVersion || VERSION_ACTUAL_APP,
          latestVersion: data.latestVersion || VERSION_ACTUAL_APP,
          repoUrl: data.repoUrl || repoUrl,
        };
      }
    } catch {
      // Respaldo directo contra API pública de GitHub si no hay puente activo
    }
  }

  try {
    const ghResp = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`,
      {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      }
    );
    if (ghResp.status === 404) {
      return {
        ok: true,
        isExe: false,
        currentVersion: VERSION_ACTUAL_APP,
        latestVersion: VERSION_ACTUAL_APP,
        updateAvailable: false,
        repoUrl,
      };
    }
    if (!ghResp.ok) {
      throw new Error(`HTTP ${ghResp.status}`);
    }
    const rel = (await ghResp.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      published_at?: string;
      html_url?: string;
      assets?: { name?: string; browser_download_url?: string; size?: number }[];
    };
    const latestVersion =
      (rel.tag_name || '').replace(/^[vV]/, '').trim() || VERSION_ACTUAL_APP;
    const exeAsset =
      (rel.assets || []).find(
        (a) => (a.name || '').toLowerCase() === 'renombramiento-clinico-cec.exe'
      ) || (rel.assets || []).find((a) => (a.name || '').toLowerCase().endsWith('.exe'));
    const downloadUrl = exeAsset?.browser_download_url || '';

    return {
      ok: true,
      isExe: false,
      currentVersion: VERSION_ACTUAL_APP,
      latestVersion,
      updateAvailable:
        compararVersionesSemanticas(latestVersion, VERSION_ACTUAL_APP) > 0 &&
        Boolean(downloadUrl),
      releaseName: rel.name || `Versión ${latestVersion}`,
      releaseNotes: rel.body || '',
      publishedAt: rel.published_at || '',
      releaseUrl: rel.html_url || `${repoUrl}/releases`,
      downloadUrl,
      assetName: exeAsset?.name || '',
      assetSize: exeAsset?.size || 0,
      repoUrl,
    };
  } catch {
    return {
      ok: false,
      isExe: false,
      currentVersion: VERSION_ACTUAL_APP,
      latestVersion: VERSION_ACTUAL_APP,
      updateAvailable: false,
      error: 'No se pudo conectar con GitHub para verificar actualizaciones.',
      repoUrl,
    };
  }
}

export async function aplicarActualizacionExe(
  downloadUrl: string,
  sha256?: string
): Promise<{ ok: boolean; restarting?: boolean; error?: string }> {
  try {
    const resp = await fetch('./__cec_fs/apply-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        downloadUrl,
        sha256: sha256 || '',
      }),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      restarting?: boolean;
      error?: string;
    };
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || 'No se pudo instalar la actualización.',
      };
    }
    return { ok: true, restarting: Boolean(data.restarting) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
