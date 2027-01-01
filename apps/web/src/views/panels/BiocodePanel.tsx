import { useEffect, useState } from 'react';
import type { BicodeImportPreview } from '../../contracts';
import { apiClient } from '../../api/client';
import { encodeFullBackupBiocode } from '../../api/biocode';
import { buildFullBackupPayloadFromArchive, getLocalArchive, mergeBlueprintLists } from '../../storage/archive';
import { getLastRetrievedCodeText, useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { SectionTitle } from '../../components/common';
import { copyTextSafe, downloadTextBlob } from '../../components/uiHelpers';

type ExportKind = 'selected' | 'world' | 'full';
type StudioTab = 'export' | 'import' | 'retrieval';

function textCodeToBinaryBytes(text: string): Uint8Array {
  const trimmed = text.trim();
  const dot = trimmed.indexOf('.');
  const body = dot >= 0 ? trimmed.slice(dot + 1) : trimmed;
  const b64 = body.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function ImportPreviewBox({
  preview,
  mode,
  setMode,
  password,
  busy,
  onConfirm
}: {
  preview: BicodeImportPreview;
  mode: 'merge' | 'overwrite' | 'spawn-new';
  setMode: (m: 'merge' | 'overwrite' | 'spawn-new') => void;
  password: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { locale } = useT();
  const ext = preview as BicodeImportPreview & { requiresPassword?: boolean; passwordInvalid?: boolean };
  const needsPassword = Boolean(ext.requiresPassword);

  return (
    <div className="subcard" style={{ borderColor: needsPassword ? 'rgba(245,158,11,0.5)' : 'rgba(45,212,191,0.4)', marginTop: 8 }} data-testid="biocode-preview-box">
      <div className="row-wrap" style={{ marginBottom: 7 }}>
        <span className="badge badge-blue mono">{preview.kind}</span>
        <span className="badge">格式 v{preview.formatVersion}</span>
        {preview.encrypted ? <span className="badge badge-amber">AES-GCM 加密</span> : <span className="badge">未加密离线码</span>}
        {preview.organismSpeciesName ? <span className="badge badge-muted">{preview.organismSpeciesName}</span> : null}
      </div>

      {needsPassword ? (
        <div className="notice notice-warn" style={{ marginBottom: 8 }}>
          <Icon name="lock" size={16} />
          <span>
            {ext.passwordInvalid
              ? (locale === 'zh' ? '密码错误或密文损坏，请核对密码后重新点击「生成预览」。' : 'Incorrect password. Re-enter and preview again.')
              : (locale === 'zh' ? '此生物码已加密，需要输入密码才能解锁内容预览与确认导入。请在上方密码框输入密码后再次点击「生成预览」。' : 'Password required. Enter password above and click Preview again.')}
          </span>
        </div>
      ) : null}

      <div className="kv-grid" style={{ fontSize: 11, marginBottom: 7 }}>
        {Object.entries(preview.summary).map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <span className="kv-key">{k}</span>
            <span className="kv-val" style={{ fontFamily: k.length > 8 ? 'inherit' : undefined, textAlign: 'right' }}>{String(v)}</span>
          </div>
        ))}
        {preview.worldIds.length > 0 ? (
          <>
            <span className="kv-key">World IDs</span>
            <span className="kv-val">{preview.worldIds.slice(0, 6).map((id) => id.slice(0, 10)).join(', ')}{preview.worldIds.length > 6 ? ` (+${preview.worldIds.length - 6})` : ''}</span>
          </>
        ) : null}
      </div>

      <div className="field-label" style={{ marginBottom: 5 }}>{locale === 'zh' ? '导入模式选择' : 'Import mode'}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 8 }}>
        {([
          ['merge', 'merge 合并', '单生物：合并替换当前选中个体的基因组/身体/脑；世界：合并独特物种与个体；全量备份：合并进本地分支库。'],
          ['overwrite', 'overwrite 覆盖（先自动备份当前存档）', '覆盖当前世界或本地世界库；执行前系统会自动生成置顶保护的当前世界安全备份，且不含任何云端货币。'],
          ['spawn-new', 'spawn-new 作为新个体或新分支加入', '单生物作为独立新个体放入当前世界；世界快照载入为新的独立分支副本，不干扰原世界。']
        ] as const).map(([id, label, desc]) => (
          <label key={id} className="row" style={{ alignItems: 'flex-start', gap: 7, padding: '5px 7px', borderRadius: 6, background: mode === id ? 'rgba(45,212,191,0.1)' : 'rgba(5,18,32,0.5)', cursor: needsPassword ? 'not-allowed' : 'pointer' }}>
            <input type="radio" name="biocode-import-mode" checked={mode === id} disabled={needsPassword || (!preview.requiresModeChoice && id !== 'merge')} onChange={() => setMode(id)} style={{ marginTop: 3 }} />
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--teal-soft)' }}>{label}</div>
              <div className="muted" style={{ fontSize: 10.5, lineHeight: 1.4 }}>{desc}</div>
            </div>
          </label>
        ))}
      </div>

      <button type="button" className="btn btn-primary btn-sm" disabled={needsPassword || busy} onClick={onConfirm} data-testid="biocode-confirm-import">
        <Icon name="check" size={14} />
        {busy ? '正在执行导入...' : (locale === 'zh' ? '确认执行导入' : 'Confirm import')}
      </button>
      {password ? <span className="muted" style={{ fontSize: 10.5, marginLeft: 8 }}>将使用当前密码框内容尝试解密确认</span> : null}
    </div>
  );
}

export function BiocodePanel() {
  const { t, locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const exportSelectedOrganismCode = useWorkbenchStore((s) => s.exportSelectedOrganismCode);
  const exportWorldCode = useWorkbenchStore((s) => s.exportWorldCode);
  const downloadSelectedOrganismFile = useWorkbenchStore((s) => s.downloadSelectedOrganismFile);
  const downloadFullBackupFile = useWorkbenchStore((s) => s.downloadFullBackupFile);
  const previewBicodeImport = useWorkbenchStore((s) => s.previewBicodeImport);
  const confirmBicodeImport = useWorkbenchStore((s) => s.confirmBicodeImport);
  const fetchRetrievalCode = useWorkbenchStore((s) => s.fetchRetrievalCode);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [tab, setTab] = useState<StudioTab>('export');
  const [exportKind, setExportKind] = useState<ExportKind>('selected');
  const [exportPassword, setExportPassword] = useState('');
  const [code, setCode] = useState('');
  const [exportBusy, setExportBusy] = useState(false);

  const [importText, setImportText] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [preview, setPreview] = useState<BicodeImportPreview | null>(null);
  const [mode, setMode] = useState<'merge' | 'overwrite' | 'spawn-new'>('merge');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');

  const [retrievalCode, setRetrievalCode] = useState('');
  const [retrievalBusy, setRetrievalBusy] = useState(false);

  const pwdInvalid = exportPassword.length > 0 && exportPassword.length < 4;

  const doExport = async (kind: ExportKind) => {
    if (pwdInvalid || exportBusy) return;
    setExportBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 20));
      let out = '';
      if (kind === 'selected') {
        const st = useWorkbenchStore.getState();
        const candidate =
          st.selectedOrganism ??
          (st.selectedOrganismId ? st.world?.organisms.find((o) => o.id === st.selectedOrganismId) : undefined) ??
          st.world?.organisms.find((o) => o.alive) ??
          st.world?.organisms[0] ??
          null;
        if (!candidate) {
          pushToast(locale === 'zh' ? '当前世界暂无生物个体可供导出，请先孵化或推进世代' : 'No organism available to export', 'warning');
          return;
        }
        if (st.selectedOrganismId !== candidate.id || !st.selectedOrganism) {
          await useWorkbenchStore.getState().selectOrganism(candidate.id);
        }
        out = await exportSelectedOrganismCode(exportPassword || undefined);
      } else if (kind === 'world') {
        out = await exportWorldCode(exportPassword || undefined);
      } else {
        const archive = await getLocalArchive();
        const liveWorld = useWorkbenchStore.getState().world;
        const payload = buildFullBackupPayloadFromArchive(archive, liveWorld ? [{ world: liveWorld, branchLabel: `${liveWorld.name}（实时导出）` }] : [], 30);
        if (liveWorld) payload.customGeneCards = mergeBlueprintLists(payload.customGeneCards, liveWorld.customGeneCards ?? {});
        out = await encodeFullBackupBiocode(payload, exportPassword ? { password: exportPassword } : {});
        pushToast(`全量备份文本已生成（${payload.worlds.length} 个世界，不含云端货币）`, 'success');
      }
      setCode(out);
    } catch (err) {
      pushToast(`导出失败：${err instanceof Error ? err.message : String(err)}`, 'warning');
    } finally {
      setExportBusy(false);
    }
  };

  useEffect(() => {
    const pendingSession = sessionStorage.getItem('biology-pending-biocode');
    const retrieved = getLastRetrievedCodeText();
    const pending = pendingSession || (retrieved ? retrieved : '');
    if (pending) {
      sessionStorage.removeItem('biology-pending-biocode');
      setImportText(pending);
      setTab('import');
      void runPreview(pending, '');
    }
    // Selected organism code is exported on explicit button click via the store method.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runPreview = async (textOrFile?: string | File | null, password = importPassword) => {
    const source = textOrFile !== undefined && textOrFile !== null ? textOrFile : (importFile ?? importText);
    if ((typeof source === 'string' && !source.trim()) || !source) {
      setImportError(locale === 'zh' ? '请先粘贴生物码文本或选择 .bio 文件。' : 'Paste a code or choose a file first.');
      return;
    }
    setImportBusy(true);
    setImportError('');
    try {
      const p = await previewBicodeImport(source, password || undefined);
      setPreview(p);
      setMode(p.requiresModeChoice === false ? 'merge' : p.isSingleOrganism ? 'spawn-new' : 'merge');
    } catch (err) {
      setPreview(null);
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!preview) return;
    setImportBusy(true);
    try {
      await confirmBicodeImport(preview, importPassword || undefined, mode);
      setPreview(null);
    } finally {
      setImportBusy(false);
    }
  };

  const downloadCurrent = async () => {
    if (exportKind === 'selected') {
      await downloadSelectedOrganismFile(exportPassword || undefined);
    } else if (exportKind === 'full') {
      await downloadFullBackupFile(exportPassword || undefined);
    } else if (code) {
      try {
        const bytes = textCodeToBinaryBytes(code);
        downloadTextBlob(`biology-world-${Date.now().toString(36)}.bio`, bytes);
        pushToast('世界快照 .bio 二进制文件已下载', 'success');
      } catch {
        downloadTextBlob(`biology-world-${Date.now().toString(36)}.bio`, code, 'text/plain');
      }
    } else {
      pushToast('请先生成世界代码再下载文件', 'warning');
    }
  };

  return (
    <div data-testid="panel-biocode-body">
      <div className="pill-tabs" style={{ marginBottom: 10 }}>
        <button type="button" className={`btn btn-xs${tab === 'export' ? ' active' : ''}`} onClick={() => setTab('export')} data-testid="biocode-tab-export">
          {locale === 'zh' ? '离线导出' : 'Export'}
        </button>
        <button type="button" className={`btn btn-xs${tab === 'import' ? ' active' : ''}`} onClick={() => setTab('import')} data-testid="biocode-tab-import">
          {locale === 'zh' ? '导入文本 / 文件' : 'Import File'}
        </button>
        <button type="button" className={`btn btn-xs${tab === 'retrieval' ? ' active' : ''}`} onClick={() => setTab('retrieval')} data-testid="biocode-tab-retrieval">
          {locale === 'zh' ? '导入取件码' : 'Retrieval Code'}
        </button>
      </div>

      <div className="notice" style={{ marginBottom: 9, fontSize: 11 }}>
        <Icon name="shield" size={16} />
        <span>
          <strong>格式版本 v1</strong>（CBOR + zlib 压缩 + SHA-256 完整性校验）。保证<strong>不含云端货币</strong>：不包含钱包余额、市场挂单、云端令牌。密码加密采用 PBKDF2 派生密钥 + AES-GCM 零知识加密，服务器和本应用都无法找回丢失的密码。
        </span>
      </div>

      {tab === 'export' ? (
        <div>
          <div className="pill-tabs">
            <button type="button" className={`btn btn-xs${exportKind === 'selected' ? ' active' : ''}`} onClick={() => setExportKind('selected')}>单生物个体</button>
            <button type="button" className={`btn btn-xs${exportKind === 'world' ? ' active' : ''}`} onClick={() => setExportKind('world')}>当前整个世界</button>
            <button type="button" className={`btn btn-xs${exportKind === 'full' ? ' active' : ''}`} onClick={() => setExportKind('full')}>完整账号备份</button>
          </div>

          <div className="subcard">
            <div className="field">
              <span className="field-label">{locale === 'zh' ? '加密密码（留空则不加密，非空需至少 4 位）' : 'Optional password (min 4 chars)'}</span>
              <input type="password" className="input mono" autoComplete="new-password" value={exportPassword} onChange={(e) => setExportPassword(e.target.value)} placeholder={locale === 'zh' ? '留空生成 BIOR1. 明文便携码' : 'Leave blank for BIOR1.'} />
              {pwdInvalid ? <span className="text-coral" style={{ fontSize: 11 }}>密码至少需要 4 位字符</span> : null}
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={exportBusy || pwdInvalid || (exportKind === 'selected' && !selected && !selectedId && !world?.organisms.length)}
                onClick={() => void doExport(exportKind)}
                data-testid="biocode-export-button"
              >
                <Icon name="key" size={14} />
                {exportBusy ? '正在压缩编码...' : exportKind === 'selected' ? '导出选中生物' : exportKind === 'world' ? '导出当前世界代码' : '导出完整账号备份代码'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!code || exportBusy}
                onClick={async () => {
                  const ok = await copyTextSafe(code);
                  pushToast(ok ? '生物码已复制到剪贴板' : '复制失败，请手动选择文本复制', ok ? 'success' : 'warning');
                }}
                data-testid="biocode-copy-button"
              >
                <Icon name="copy" size={14} />
                {t('action.copy')}
              </button>
              <button type="button" className="btn btn-sm btn-amber" disabled={exportBusy} onClick={() => void downloadCurrent()} data-testid="biocode-download-button">
                <Icon name="download" size={14} />
                {locale === 'zh' ? '下载 .bio 文件' : 'Download .bio'}
              </button>
            </div>
          </div>

          <textarea
            className="textarea"
            rows={6}
            readOnly
            value={code}
            placeholder={locale === 'zh' ? '点击上方导出按钮，此处将生成以 BIOR1. 开头的纯离线字符串...' : 'Generated biocode appears here'}
            aria-label={locale === 'zh' ? '导出的生物码文本' : 'Exported biocode text'}
            data-testid="biocode-output"
          />
          <div className="muted" style={{ fontSize: 10.5, marginTop: 4 }}>
            {code ? `长度 ${code.length.toLocaleString('en-US')} 字符 | 前缀 ${code.slice(0, 6)}` : '尚未生成字符串'}
            {' | 大型全量备份或加密文本可能很长，建议优先使用「下载 .bio 文件」保存二进制容器。'}
          </div>
        </div>
      ) : null}

      {tab === 'import' ? (
        <div>
          <div className="subcard">
            <div className="field">
              <span className="field-label">{locale === 'zh' ? '粘贴生物码（支持 BIOR1. / BIOE1. / JSON）' : 'Paste biocode text'}</span>
              <textarea
                className="textarea"
                rows={5}
                value={importText}
                onChange={(e) => { setImportText(e.target.value); setImportFile(null); }}
                placeholder="BIOR1...."
                data-testid="biocode-import-input"
              />
            </div>
            <div className="row" style={{ marginBottom: 7 }}>
              <label className="btn btn-xs" style={{ cursor: 'pointer' }}>
                <Icon name="upload" size={14} />
                {locale === 'zh' ? '选择 .bio / .txt / .json 文件' : 'Choose file'}
                <input
                  type="file"
                  accept=".bio,.txt,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setImportFile(f);
                    setImportText('');
                    if (f) void runPreview(f, importPassword);
                  }}
                />
              </label>
              {importFile ? <span className="badge badge-blue mono">{importFile.name} ({importFile.size} B)</span> : null}
            </div>
            <div className="field">
              <span className="field-label">{locale === 'zh' ? '解密密码（若已加密）' : 'Decryption password'}</span>
              <input type="password" className="input mono" autoComplete="off" value={importPassword} onChange={(e) => setImportPassword(e.target.value)} />
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={importBusy} onClick={() => void runPreview()} data-testid="biocode-preview-button">
              <Icon name="search" size={14} />
              {importBusy ? '解析中...' : (locale === 'zh' ? '生成导入预览' : 'Preview import')}
            </button>
          </div>
          {importError ? <div className="notice notice-danger" style={{ marginTop: 7 }}><Icon name="error" size={16} /><span>{importError}</span></div> : null}
        </div>
      ) : null}

      {tab === 'retrieval' ? (
        <div className="subcard">
          <div className="field">
            <span className="field-label">{locale === 'zh' ? '云端取件码' : 'Cloud retrieval code'}</span>
            <input className="input mono" value={retrievalCode} onChange={(e) => setRetrievalCode(e.target.value)} placeholder="BIO-XXXX..." />
          </div>
          <div className="field">
            <span className="field-label">{locale === 'zh' ? '内容加密密码（如发布者加密过）' : 'Password if encrypted'}</span>
            <input type="password" className="input mono" value={importPassword} onChange={(e) => setImportPassword(e.target.value)} />
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!retrievalCode.trim() || retrievalBusy}
              onClick={async () => {
                setRetrievalBusy(true);
                setImportError('');
                try {
                  const { encodedData } = await apiClient.resolveRetrievalCode(retrievalCode.trim());
                  setImportText(encodedData);
                  await runPreview(encodedData, importPassword);
                } catch (err) {
                  setPreview(null);
                  setImportError(`解析取件码失败：${err instanceof Error ? err.message : String(err)}`);
                } finally {
                  setRetrievalBusy(false);
                }
              }}
              data-testid="biocode-resolve-code-btn"
            >
              <Icon name="download" size={14} />
              {retrievalBusy ? '拉取中' : '拉取并生成导入预览'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!retrievalCode.trim()}
              onClick={() => void fetchRetrievalCode(retrievalCode)}
            >
              使用 Store 默认方式直接导入
            </button>
          </div>
          {getLastRetrievedCodeText() ? (
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted" style={{ fontSize: 10.5 }}>检测到本地缓存了最近解析的取件码数据</span>
              <button type="button" className="btn btn-xs" onClick={() => { const cached = getLastRetrievedCodeText(); setImportText(cached); setTab('import'); void runPreview(cached, importPassword); }}>
                载入缓存预览
              </button>
            </div>
          ) : null}
          {importError ? <div className="notice notice-danger" style={{ marginTop: 8 }}>{importError}</div> : null}
        </div>
      ) : null}

      {preview ? (
        <ImportPreviewBox preview={preview} mode={mode} setMode={setMode} password={importPassword} busy={importBusy} onConfirm={() => void confirmImport()} />
      ) : null}

      <SectionTitle icon="info">离线安全须知</SectionTitle>
      <div className="muted" style={{ fontSize: 10.5, lineHeight: 1.55 }}>
        外部导入的生物、世界或全量备份会被写入 externalImportCount 来源标记。此后上传云端或提交普通排行榜时，服务器将依据隔离规则把它们放入特殊分区，以保护普通原生生态经济。
      </div>
    </div>
  );
}

export default BiocodePanel;
