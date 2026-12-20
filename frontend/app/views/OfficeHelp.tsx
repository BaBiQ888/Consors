import {
  Armchair,
  Building2,
  Clock3,
  FileText,
  LayoutGrid,
  MessagesSquare,
  Monitor,
  MousePointer2,
  Move,
  PawPrint,
  UsersRound,
} from 'lucide-react'
import { type ShellState } from '../hooks/useShell'

export function OfficeHelp({ close, duty }: Pick<ShellState, 'close' | 'duty'>) {
  return (
    <>
      <div className="guide">
        <p>
          <LayoutGrid />
          悬停在员工或姓名牌上选择聊天、交代工作、协作或查看进度。触屏轻点打开，键盘聚焦姓名牌后按向下键。也可以写好任务便签，拖给小人或选择员工。
          把一位员工拖到同事身上，前者负责，后者可参与。松开只准备草稿，核对权限并确认后才会执行。
          左上角「楼层导览」可切换房间、邀请两位空闲员工茶歇，或请员工到办公室汇报任务验收情况。日常活动随派工和开会中断，不消耗模型额度。
        </p>
        <p>
          <Monitor />
          在员工「档案」里打开「AI
          设置」，选择模型和工具。在「私聊交付」中选「自主处理」，让员工选择一种做法或请求补资料。
        </p>
        <p>
          <UsersRound />
          点「目标派工」，写下目标。确认人选后派工，验收团队简报后可保存个人经验。
        </p>
        <p>
          <FileText />
          在“项目 →
          文件中心”打开交付稿，点“批注返工”或“编辑正文”。选择要验收的版本后归档，再决定是否给部门记住写法。
        </p>
        <p>
          <MessagesSquare />
          在“会议”或“项目”里新建协作项目，交代目标，选择负责人。核对权限后再派工。需要正文和封面时，选择“首发文章模板”召开选题会。
        </p>
        <p>
          <Building2 />
          左上角切换或重命名公司。创建公司时可选五种行业团队，或从空白公司开始。
        </p>
        <p>
          <MousePointer2 />
          悬停在员工头上选择“交代工作”。填写目标和资料，核对派工后授权。验收后可另存、打开或下载文件。
        </p>
        <p>
          <Move />
          拖动画面平移，滚轮缩放。按 0 重置视角，按 Esc 返回办公室。
        </p>
        <p>
          <Armchair />
          在「布置」里选择「平面建造」，画出房间、指定部门或添加隔断。切回 3D
          可以拖动和旋转家具。布局自动保存。
        </p>
        <p>
          <Clock3 />
          点顶部时钟切换昼夜。工位上的信封表示待验收，感叹号表示需要你处理。
        </p>
        <p>
          <FileText />
          在员工私聊里选择「资料核查」，勾选授权后即可查找原文。没找到依据时，可以补充资料再试。
        </p>
        <p>
          <PawPrint />
          点击橘猫或柯基和它们玩。空闲时，员工会自己去茶水间或休息区。
        </p>
      </div>
      <p className="description">
        {duty
          ? '私聊、会议发言、出稿与返工由本机后台执行。确认接单后可关页，保持服务运行。打开秘书简报核对预算和结果。'
          : '当前为双击版，离线执行。需要关页工作和秘书简报时，在项目目录运行 npm start 打开本机服务。'}
      </p>
      <button className="primary wide" onClick={close}>
        回到办公室
      </button>
    </>
  )
}
