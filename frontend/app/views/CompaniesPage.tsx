import {
  Building2,
  Cat,
  Check,
  Cloud,
  Dog,
  Download,
  Handshake,
  Pencil,
  Save as SaveIcon,
  Upload,
} from 'lucide-react'
import { desktopClient } from '../../infrastructure/transport/desktop'
import { DesktopStorage } from './DesktopStorage'
import { Modal } from './display'
import { type ShellState } from '../hooks/useShell'

export function CompaniesPage({
  c,
  data,
  duty,
  exportFile,
  importFile,
  importRef,
  preview, confirmImport, cancelImport, canWrite,
  open,
  operate,
  page,
  switchTo,
  viewVersions,
  world,
}: Pick<
  ShellState,
  | 'c'
  | 'data'
  | 'duty'
  | 'exportFile'
  | 'importFile'
  | 'importRef'
  | 'preview' | 'confirmImport' | 'cancelImport' | 'canWrite'
  | 'open'
  | 'operate'
  | 'page'
  | 'switchTo'
  | 'viewVersions'
  | 'world'
>) {
  return (
    <>
      {page === 'company' && (
        <>
          <div className="description">每家公司都有独立的员工、布局和项目记录。</div>
          {data.companies.map((y) => (
            <button key={y.id} className="row company" onClick={() => switchTo(y)}>
              <Building2 />
              <div className="row-text">
                <strong>{y.name}</strong>
                <small>
                  {y.depts.length} 个部门 · {y.staff.length} 位员工
                </small>
              </div>
              {y.id === c.id && <Check />}
            </button>
          ))}
          <div className="pair">
            <button className="secondary" onClick={() => operate(22)}>
              <Cloud />
              云端同步
            </button>
            <button className="secondary" onClick={() => operate(23)}>
              <Handshake />
              公司间协作
            </button>
          </div>
          <button className="secondary wide" onClick={() => open('rename')}>
            <Pencil />
            修改当前公司名称
          </button>
          <div className="sub divider">
            <h3>本地存档</h3>
          </div>
          <div className="pair">
            <button className="secondary" onClick={exportFile}>
              <Download />
              导出存档
            </button>
            <button className="secondary" onClick={() => importRef.current?.click()}>
              <Upload />
              导入存档
            </button>
          </div>
          <button className="secondary wide" onClick={() => viewVersions(true)}>
            <SaveIcon />
            版本备份
          </button>
          {desktopClient && <DesktopStorage workspace={desktopClient.workspace} count={data.companies.length} writable={canWrite} />}
          {preview && <Modal title="核对公司存档" close={cancelImport}>
            <div className="ws-stack">
              <h3>{preview.preview.name}</h3>
              <p>公司存档 v1 · {Math.ceil(preview.preview.bytes / 1024)} KiB</p>
              <p>{preview.preview.staff} 位员工 · {preview.preview.projects} 个项目 · {preview.preview.tasks} 项任务 · {preview.documents} 份知识资料</p>
              <p>将新建「{preview.copy.name}」，保留所有现有公司和原始文件。</p>
              <p className="description">不带入密钥、登录、账本、长期记忆和工具授权。员工模型与资料权限需重新设置。未结工作请回原入口核对，不会在这里重新派工。</p>
              <div className="pair">
                <button className="secondary" onClick={cancelImport}>取消</button>
                <button className="primary" onClick={confirmImport}>确认导入副本</button>
              </div>
            </div>
          </Modal>}
          <input
            type="file"
            ref={importRef}
            hidden
            accept=".json,application/json"
            aria-label="选择存档"
            onChange={(ev) => {
              importFile(ev.target.files?.[0])
              ev.target.value = ''
            }}
          />
          <p className="description">
            导入时创建独立副本，保留现有公司。存档不含后台计划、跨公司合同或限时资料，合同可在公司间协作中单独下载。
          </p>
          <div className="sub divider">
            <h3>宠物伙伴</h3>
          </div>
          <div className="pair">
            <button className="secondary" onClick={() => world.current?.play('0')}>
              <Cat />
              摸摸橘子
            </button>
            <button className="secondary" onClick={() => world.current?.play('1')}>
              <Dog />
              逗逗豆包
            </button>
          </div>
          <p className="description">
            {desktopClient ? '公司和工单保存在本机工作区。' : '公司存档保存在当前浏览器。请使用同一浏览器和同一路径打开。'}
            {duty && '后台任务与费用记录仅在本机服务中保留，导入副本不会继续执行。'}
          </p>
        </>
      )}
    </>
  )
}
