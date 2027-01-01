import { useState } from 'react';
import type { RetrievalCodeRecord } from '@biology/shared';
import { getLastRetrievedCodeText, useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { Icon } from '../icons/Icon';
import { SectionTitle } from '../components/common';
import { copyTextSafe, formatBytes } from '../components/uiHelpers';

type CodeKind = RetrievalCodeRecord['kind'];

export function RetrievalCodeManager() {
  const { locale } = useT();
  const retrievalCodes = useWorkbenchStore((s) => s.retrievalCodes);
  const cloudUser = useWorkbenchStore((s) => s.cloudUser);
  const createCloudRetrievalCode = useWorkbenchStore((s) => s.createCloudRetrievalCode);
  const fetchRetrievalCode = useWorkbenchStore((s) => s.fetchRetrievalCode);
  const revokeRetrievalCode = useWorkbenchStore((s) => s.revokeRetrievalCode);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const openPanel = useWorkbenchStore((s) => s.openPanel);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [kind, setKind] = useState<CodeKind>('organism');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [recipient, setRecipient] = useState('');
  const [createdCode, setCreatedCode] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [resolveInput, setResolveInput] = useState('');
  const [resolveBusy, setResolveBusy] = useState(false);

  const createCode = async () => {
    if (createBusy) return;
    setCreateBusy(true);
    try {
      const code = await createCloudRetrievalCode({
        kind,
        visibility,
        ...(visibility === 'private' ? { recipientGithubUsername: recipient.trim() || null } : {})
      });
      setCreatedCode(code);
    } catch {
      // Store already toasts error.
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <div>
      <SectionTitle icon="key">{locale === 'zh' ? '生成云端取件码' : 'Create Retrieval Code'}</SectionTitle>
      <div className="subcard">
        <div className="field">
          <span className="field-label">{locale === 'zh' ? '打包内容类型' : 'Payload kind'}</span>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as CodeKind)} aria-label="取件码内容类型">
            <option value="organism">organism - 当前选中单生物</option>
            <option value="world-snapshot">world-snapshot - 当前整个世界快照</option>
            <option value="full-backup">full-backup - 本地全量世界与分支备份</option>
            <option value="gene-pack">gene-pack - 自定义基因卡资源包</option>
          </select>
        </div>
        <div className="field">
          <span className="field-label">{locale === 'zh' ? '可见性' : 'Visibility'}</span>
          <select className="select" value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}>
            <option value="public">public - 任何持有取件码的人均可解析</option>
            <option value="private">private - 仅指定 GitHub 接收者可见</option>
          </select>
        </div>
        {visibility === 'private' ? (
          <div className="field">
            <span className="field-label">接收者 GitHub 用户名</span>
            <input className="input mono" value={recipient} placeholder="github username" onChange={(e) => setRecipient(e.target.value)} />
          </div>
        ) : null}
        {kind === 'full-backup' ? (
          <div className="notice notice-warn" style={{ marginBottom: 7, fontSize: 11 }}>
            全量备份体积可能非常大（包含多个世界完整基因组与细胞结构）。云端取件码对超大文本大小有限制且传输较慢，建议同时导出 .bio 二进制文件本地保存。
          </div>
        ) : null}
        <button type="button" className="btn btn-sm btn-primary" disabled={createBusy || !cloudUser} onClick={() => void createCode()} data-testid="create-retrieval-code-btn">
          <Icon name="key" size={14} />
          {createBusy ? '正在压缩上传' : '生成取件码'}
        </button>
        {!cloudUser ? <div className="muted" style={{ fontSize: 10.5, marginTop: 5 }}>{locale === 'zh' ? '生成云端取件码需要登录 GitHub 账号。' : 'Login required.'}</div> : null}

        {createdCode ? (
          <div className="subcard" style={{ marginTop: 9, marginBottom: 0, borderColor: 'rgba(45,212,191,0.45)' }} data-testid="new-retrieval-code-box">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
              <span className="badge badge-amber">仅此一次完整显示，请立即保存</span>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={async () => {
                  const ok = await copyTextSafe(createdCode);
                  pushToast(ok ? '取件码已复制' : '复制失败，请手动全选复制', ok ? 'success' : 'warning');
                }}
              >
                <Icon name="copy" size={14} />
                {locale === 'zh' ? '复制取件码' : 'Copy code'}
              </button>
            </div>
            <textarea className="textarea" readOnly value={createdCode} rows={3} onFocus={(e) => e.currentTarget.select()} aria-label="新生成的取件码" />
          </div>
        ) : null}
      </div>

      <SectionTitle icon="download">{locale === 'zh' ? '解析并导入取件码' : 'Resolve Retrieval Code'}</SectionTitle>
      <div className="subcard">
        <div className="row">
          <input className="input mono" placeholder={locale === 'zh' ? '粘贴取件码' : 'Paste retrieval code'} value={resolveInput} onChange={(e) => setResolveInput(e.target.value)} />
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={!resolveInput.trim() || resolveBusy}
            onClick={async () => {
              setResolveBusy(true);
              try {
                await fetchRetrievalCode(resolveInput.trim());
              } finally {
                setResolveBusy(false);
              }
            }}
          >
            {resolveBusy ? '拉取中' : (locale === 'zh' ? '解析导入' : 'Resolve')}
          </button>
        </div>
        <div className="muted" style={{ fontSize: 10.5, marginTop: 5 }}>
          未加密内容会以安全默认方式直接导入（单生物作为新个体加入，世界作为独立分支副本）。若内容带密码加密或需手动选择合并模式，可点击右侧按钮进入生物码工坊确认流程。
        </div>
        <div className="row-wrap" style={{ marginTop: 6 }}>
          <button
            type="button"
            className="btn btn-xs"
            disabled={!resolveInput.trim()}
            onClick={() => {
              const cached = getLastRetrievedCodeText();
              if (cached) {
                try {
                  sessionStorage.setItem('biology-pending-biocode', cached);
                } catch {
                  // Ignore.
                }
                openPanel('biocode');
                setActiveModal('import-export');
              } else {
                setActiveModal('import-export');
                pushToast('若尚未拉取过加密取件码文本，可先将内容粘贴到导入框', 'info');
              }
            }}
          >
            {locale === 'zh' ? '在生物码工坊手动预览确认' : 'Open in Biocode Studio'}
          </button>
        </div>
      </div>

      <SectionTitle icon="book" right={<span className="mono muted">{retrievalCodes.length}</span>}>
        {locale === 'zh' ? '已知取件码记录' : 'Known Retrieval Records'}
      </SectionTitle>
      {retrievalCodes.length === 0 ? (
        <div className="muted" style={{ fontSize: 11 }}>暂无取件码记录。</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {retrievalCodes.slice(0, 30).map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between', fontSize: 11, padding: '5px 7px', borderRadius: 6, background: 'rgba(5,18,32,0.65)', border: '1px solid var(--border-fine)' }}>
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 5 }}>
                  <span className="mono">{r.kind}</span>
                  <span className={`badge${r.visibility === 'private' ? ' badge-amber' : ''}`} style={{ fontSize: 9.5 }}>{r.visibility}</span>
                  {r.revokedAt ? <span className="badge badge-coral">已吊销</span> : <span className="badge">有效</span>}
                </div>
                <div className="muted mono" style={{ fontSize: 10 }}>
                  {formatBytes(r.sizeBytes)} | 下载 {r.downloadCount} 次{r.recipientGithubUsername ? ` | 仅限 ${r.recipientGithubUsername}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                disabled={Boolean(r.revokedAt) || !cloudUser}
                onClick={() => void revokeRetrievalCode(r.id)}
              >
                {locale === 'zh' ? '吊销' : 'Revoke'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
