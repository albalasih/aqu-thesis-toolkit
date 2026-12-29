import JSZip from 'jszip';
import { getAttrW, getByLocalName, getDirectChild, parseXml } from './xmlUtils';

/**
 * Resolves the *effective* formatting of paragraphs and runs the way Word does:
 * docDefaults → paragraph style chain (basedOn) → character style chain → direct formatting,
 * with theme fonts (asciiTheme / cstheme) mapped through word/theme/theme1.xml.
 *
 * Built-in styles are identified by their *name* (e.g. "heading 1"), not their styleId, because
 * Arabic-localized Word writes ids such as "a" (Normal) and "1" (Heading 1).
 */

export interface RunProps {
  ascii?: string;
  hAnsi?: string;
  cs?: string;
  szHalf?: number;
  szCsHalf?: number;
  /** Lower-case hex, 'auto', or 'theme:<name>' for theme colors other than text/dark. */
  color?: string;
  bold?: boolean;
}

export interface ParaProps {
  line?: number;
  lineRule?: string;
  firstLine?: number;
  jc?: string;
  bidi?: boolean;
  pageBreakBefore?: boolean;
  hasNumPr?: boolean;
}

export interface ResolvedParagraph extends ParaProps {
  styleId: string;
  styleName: string;
  /** 1..9 for built-in "heading N" styles (or styles based on them), else null. */
  headingLevel: number | null;
  /** True when the paragraph uses the default paragraph style (Normal). */
  isNormal: boolean;
}

interface StyleDef {
  id: string;
  name: string;
  type: string;
  basedOn: string | null;
  rPr: RunProps;
  pPr: ParaProps;
  isDefault: boolean;
}

const WORD_DEFAULT_HALF_POINTS = 20; // Word uses 10pt when nothing is specified

function onOff(el: Element | null): boolean | undefined {
  if (!el) return undefined;
  const v = (getAttrW(el, 'val') || '').toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off');
}

function numAttr(el: Element | null, name: string): number | undefined {
  const v = getAttrW(el, name);
  if (v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export class StyleResolver {
  private styles = new Map<string, StyleDef>();
  private defaultParaStyleId = 'Normal';
  private defaultRun: RunProps = {};
  private defaultPara: ParaProps = {};
  private themeFonts: Record<string, string> = {};
  private paraCache = new WeakMap<Element, ResolvedParagraph>();
  private styleRunCache = new Map<string, RunProps>();

  static async fromZip(zip: JSZip): Promise<StyleResolver> {
    const r = new StyleResolver();
    const theme = zip.file('word/theme/theme1.xml');
    if (theme) r.loadTheme(parseXml(await theme.async('string')));
    const styles = zip.file('word/styles.xml');
    if (styles) r.loadStyles(parseXml(await styles.async('string')));
    return r;
  }

  private loadTheme(themeDoc: Document): void {
    // DrawingML namespace: look elements up by local name in any namespace
    const byName = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name));
    const pick = (fontEl: Element | undefined, prefix: 'major' | 'minor') => {
      if (!fontEl) return;
      const latin = byName(fontEl, 'latin')[0];
      const cs = byName(fontEl, 'cs')[0];
      const arab = byName(fontEl, 'font').find((f) => f.getAttribute('script') === 'Arab');
      const latinFace = latin?.getAttribute('typeface') || '';
      const csFace = arab?.getAttribute('typeface') || cs?.getAttribute('typeface') || '';
      this.themeFonts[`${prefix}HAnsi`] = latinFace;
      this.themeFonts[`${prefix}Ascii`] = latinFace;
      this.themeFonts[`${prefix}Bidi`] = csFace;
    };
    pick(byName(themeDoc, 'majorFont')[0], 'major');
    pick(byName(themeDoc, 'minorFont')[0], 'minor');
  }

  /** Reads the theme-aware font of one rFonts slot ('ascii' | 'hAnsi' | 'cs'). */
  private fontSlot(rFonts: Element, slot: 'ascii' | 'hAnsi' | 'cs'): string | undefined {
    const themeAttr = slot === 'cs' ? 'cstheme' : `${slot}Theme`;
    const theme = getAttrW(rFonts, themeAttr);
    if (theme) {
      const face = this.themeFonts[theme];
      // Unknown/empty theme face: report the theme token so it is never mistaken for a valid font.
      return face || `(theme ${theme})`;
    }
    return getAttrW(rFonts, slot) || undefined;
  }

  readRunProps(rPr: Element | null): RunProps {
    const out: RunProps = {};
    if (!rPr) return out;
    const rFonts = getDirectChild(rPr, 'rFonts');
    if (rFonts) {
      out.ascii = this.fontSlot(rFonts, 'ascii');
      out.hAnsi = this.fontSlot(rFonts, 'hAnsi');
      out.cs = this.fontSlot(rFonts, 'cs');
    }
    const sz = numAttr(getDirectChild(rPr, 'sz'), 'val');
    if (sz !== undefined) out.szHalf = sz;
    const szCs = numAttr(getDirectChild(rPr, 'szCs'), 'val');
    if (szCs !== undefined) out.szCsHalf = szCs;
    const colorEl = getDirectChild(rPr, 'color');
    if (colorEl) {
      const themeColor = (getAttrW(colorEl, 'themeColor') || '').toLowerCase();
      if (themeColor && !/^(text1|dark1)$/.test(themeColor)) {
        out.color = `theme:${themeColor}`;
      } else if (themeColor) {
        out.color = 'auto';
      } else {
        out.color = (getAttrW(colorEl, 'val') || 'auto').toLowerCase();
      }
    }
    const b = onOff(getDirectChild(rPr, 'b'));
    const bCs = onOff(getDirectChild(rPr, 'bCs'));
    if (b !== undefined || bCs !== undefined) out.bold = Boolean(b || bCs);
    return out;
  }

  private readParaProps(pPr: Element | null): ParaProps {
    const out: ParaProps = {};
    if (!pPr) return out;
    const sp = getDirectChild(pPr, 'spacing');
    const line = numAttr(sp, 'line');
    if (line !== undefined) {
      out.line = line;
      out.lineRule = getAttrW(sp, 'lineRule') || 'auto';
    }
    const ind = getDirectChild(pPr, 'ind');
    if (ind) {
      const fl = numAttr(ind, 'firstLine');
      const hanging = numAttr(ind, 'hanging');
      if (fl !== undefined) out.firstLine = fl;
      else if (hanging !== undefined) out.firstLine = -hanging;
    }
    const jc = getAttrW(getDirectChild(pPr, 'jc'), 'val');
    if (jc) out.jc = jc;
    const bidi = onOff(getDirectChild(pPr, 'bidi'));
    if (bidi !== undefined) out.bidi = bidi;
    const pbb = onOff(getDirectChild(pPr, 'pageBreakBefore'));
    if (pbb !== undefined) out.pageBreakBefore = pbb;
    if (getDirectChild(pPr, 'numPr')) out.hasNumPr = true;
    return out;
  }

  private loadStyles(stylesDoc: Document): void {
    const docDefaults = getByLocalName(stylesDoc, 'docDefaults')[0];
    if (docDefaults) {
      const rPrDefault = getDirectChild(docDefaults, 'rPrDefault');
      this.defaultRun = this.readRunProps(rPrDefault ? getDirectChild(rPrDefault, 'rPr') : null);
      const pPrDefault = getDirectChild(docDefaults, 'pPrDefault');
      this.defaultPara = this.readParaProps(pPrDefault ? getDirectChild(pPrDefault, 'pPr') : null);
    }
    for (const st of getByLocalName(stylesDoc, 'style')) {
      const id = getAttrW(st, 'styleId') || '';
      if (!id) continue;
      const def: StyleDef = {
        id,
        name: (getAttrW(getDirectChild(st, 'name'), 'val') || id).toLowerCase(),
        type: getAttrW(st, 'type') || 'paragraph',
        basedOn: getAttrW(getDirectChild(st, 'basedOn'), 'val'),
        rPr: this.readRunProps(getDirectChild(st, 'rPr')),
        pPr: this.readParaProps(getDirectChild(st, 'pPr')),
        isDefault: getAttrW(st, 'default') === '1'
      };
      this.styles.set(id, def);
      if (def.type === 'paragraph' && def.isDefault) this.defaultParaStyleId = id;
    }
  }

  private chain(styleId: string | null): StyleDef[] {
    const out: StyleDef[] = [];
    const seen = new Set<string>();
    let cur = styleId ? this.styles.get(styleId) : undefined;
    while (cur && !seen.has(cur.id) && out.length < 20) {
      seen.add(cur.id);
      out.unshift(cur); // base first
      cur = cur.basedOn ? this.styles.get(cur.basedOn) : undefined;
    }
    return out;
  }

  styleName(styleId: string): string {
    return this.styles.get(styleId)?.name ?? styleId.toLowerCase();
  }

  /** Heading level of a style by built-in name ("heading N"), following basedOn. */
  headingLevelOfStyle(styleId: string): number | null {
    for (const st of this.chain(styleId).reverse()) {
      const m = st.name.match(/^heading\s*([1-9])$/);
      if (m) return Number(m[1]);
    }
    // Fallback for documents without styles.xml entries
    const m = styleId.match(/^Heading([1-9])$/i);
    return m ? Number(m[1]) : null;
  }

  paragraph(p: Element): ResolvedParagraph {
    const cached = this.paraCache.get(p);
    if (cached) return cached;
    const pPr = getDirectChild(p, 'pPr');
    const styleId = getAttrW(pPr ? getDirectChild(pPr, 'pStyle') : null, 'val') || this.defaultParaStyleId;
    const merged: ParaProps = { ...this.defaultPara };
    for (const st of this.chain(styleId)) Object.assign(merged, st.pPr);
    Object.assign(merged, this.readParaProps(pPr));
    const res: ResolvedParagraph = {
      ...merged,
      styleId,
      styleName: this.styleName(styleId),
      headingLevel: this.headingLevelOfStyle(styleId),
      isNormal: styleId === this.defaultParaStyleId
    };
    this.paraCache.set(p, res);
    return res;
  }

  private styleRunProps(styleId: string | null): RunProps {
    const key = styleId ?? '';
    const hit = this.styleRunCache.get(key);
    if (hit) return hit;
    const merged: RunProps = {};
    for (const st of this.chain(styleId)) mergeRun(merged, st.rPr);
    this.styleRunCache.set(key, merged);
    return merged;
  }

  /** Effective run formatting (direct > character style > paragraph style > docDefaults). */
  run(r: Element, p: Element): Required<Pick<RunProps, 'ascii' | 'cs' | 'szHalf' | 'szCsHalf' | 'color'>> & {
    hAnsi: string;
    bold: boolean;
  } {
    const para = this.paragraph(p);
    const rPr = getDirectChild(r, 'rPr');
    const rStyle = getAttrW(rPr ? getDirectChild(rPr, 'rStyle') : null, 'val');
    const merged: RunProps = { ...this.defaultRun };
    mergeRun(merged, this.styleRunProps(para.styleId));
    if (rStyle) mergeRun(merged, this.styleRunProps(rStyle));
    mergeRun(merged, this.readRunProps(rPr));
    const szHalf = merged.szHalf ?? WORD_DEFAULT_HALF_POINTS;
    return {
      ascii: merged.ascii ?? 'Times New Roman',
      hAnsi: merged.hAnsi ?? merged.ascii ?? 'Times New Roman',
      cs: merged.cs ?? 'Times New Roman',
      szHalf,
      szCsHalf: merged.szCsHalf ?? szHalf,
      color: merged.color ?? 'auto',
      bold: merged.bold ?? false
    };
  }
}

function mergeRun(target: RunProps, src: RunProps): void {
  for (const k of Object.keys(src) as Array<keyof RunProps>) {
    if (src[k] !== undefined) (target as Record<string, unknown>)[k] = src[k];
  }
}

export function isBlackColor(color: string): boolean {
  return color === 'auto' || color === '000000' || color === '000';
}
