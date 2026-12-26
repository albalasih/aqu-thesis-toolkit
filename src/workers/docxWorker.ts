import { RulesConfig } from '../schemas/configSchema';
import { checkThesisDocx, FormatCheckReport } from '../ooxml/formatChecker';
import { applySafeAutoFix, SafeAutoFixOptions, SafeAutoFixResult } from '../ooxml/safeAutoFix';

export type WorkerRequest =
  | {
      id: number;
      type: 'check';
      buffer: ArrayBuffer;
      fileName: string;
      rules: RulesConfig;
      overrideLanguage?: 'ar' | 'en';
    }
  | {
      id: number;
      type: 'autofix';
      buffer: ArrayBuffer;
      fileName: string;
      rules: RulesConfig;
      options: SafeAutoFixOptions;
    };

export type WorkerResponse =
  | { id: number; ok: true; type: 'check'; report: FormatCheckReport }
  | { id: number; ok: true; type: 'autofix'; result: SafeAutoFixResult }
  | { id: number; ok: false; errorCode: string };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'check') {
      const report = await checkThesisDocx(
        msg.buffer,
        msg.fileName,
        msg.rules,
        msg.overrideLanguage
      );
      const res: WorkerResponse = { id: msg.id, ok: true, type: 'check', report };
      self.postMessage(res);
    } else if (msg.type === 'autofix') {
      const result = await applySafeAutoFix(msg.buffer, msg.fileName, msg.rules, msg.options);
      const res: WorkerResponse = { id: msg.id, ok: true, type: 'autofix', result };
      self.postMessage(res, { transfer: [result.outputBytes] });
    }
  } catch (err) {
    const res: WorkerResponse = {
      id: msg.id,
      ok: false,
      errorCode: (err as Error)?.message || 'UNKNOWN_WORKER_ERROR'
    };
    self.postMessage(res);
  }
};
