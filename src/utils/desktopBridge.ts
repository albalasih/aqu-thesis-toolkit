export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export type ExternalConfigName =
  | 'rules.json'
  | 'faculties.json'
  | 'texts.json'
  | 'update-source.json';
export type ExternalTemplateName = 'AQU_Arabic_Merged.docx' | 'aqu_masters_en.docx';

export interface LoadedConfigResult {
  data: unknown;
  fromSidecar: boolean;
}

/**
 * Loads a JSON config file, prioritizing an external ./config/ folder next to the .exe
 * when running inside the Tauri desktop app, so Deanship staff can update faculties/rules
 * without recompiling the executable.
 */
export async function loadRuntimeConfigWithMeta(
  fileName: ExternalConfigName
): Promise<LoadedConfigResult> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const externalText = await invoke<string | null>('read_external_config', { fileName });
      if (externalText) {
        return { data: JSON.parse(externalText), fromSidecar: true };
      }
    } catch {
      // Fall through cleanly to bundled config asset
    }
  }

  const resp = await fetch(`./config/${fileName}?v=${Date.now()}`);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} loading config/${fileName}`);
  }
  return { data: await resp.json(), fromSidecar: false };
}

export async function loadRuntimeConfigJson(fileName: ExternalConfigName): Promise<unknown> {
  const res = await loadRuntimeConfigWithMeta(fileName);
  return res.data;
}

/**
 * Loads an official .docx template, checking an optional external ./templates/ folder
 * next to the .exe first before falling back to the embedded template.
 */
export async function loadRuntimeTemplate(fileName: ExternalTemplateName): Promise<ArrayBuffer> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const bytes = await invoke<number[] | null>('read_external_template', { fileName });
      if (bytes && bytes.length > 0) {
        const u8 = new Uint8Array(bytes);
        return u8.buffer;
      }
    } catch {
      // Fall through to bundled template
    }
  }

  const resp = await fetch(`./templates/${fileName}`);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} loading templates/${fileName}`);
  }
  return resp.arrayBuffer();
}

/**
 * Saves binary bytes (.docx) or UTF-8 text (.json) via native Windows Save-As dialog in Tauri,
 * or standard Blob browser download in web mode.
 */
export async function saveOutputFile(params: {
  data: ArrayBuffer | Uint8Array | string;
  suggestedFileName: string;
  mimeType: string;
  filterName: string;
  extension: string;
}): Promise<'saved' | 'cancelled'> {
  const { data, suggestedFileName, mimeType, filterName, extension } = params;

  if (isTauriDesktop()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const selectedPath = await save({
      defaultPath: suggestedFileName,
      filters: [{ name: filterName, extensions: [extension] }]
    });
    if (!selectedPath) return 'cancelled';

    if (typeof data === 'string') {
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      await writeTextFile(selectedPath, data);
    } else {
      const { writeFile } = await import('@tauri-apps/plugin-fs');
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
      await writeFile(selectedPath, u8);
    }
    return 'saved';
  }

  const blobPart: BlobPart =
    typeof data === 'string'
      ? data
      : data instanceof Uint8Array
      ? new Uint8Array(data).buffer
      : data;
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'saved';
}
