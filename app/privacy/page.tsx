import { LegalLayout } from '@/components/content/LegalLayout';
import type { LegalSection } from '@/components/content/LegalLayout';
import { pageMetadata } from '@/lib/brand';
import { VISIT_RETENTION_DAYS } from '@/lib/visit-policy';

export const metadata = pageMetadata('隐私政策', '本站实际数据处理与隐私说明。', '/privacy');
const SECTIONS: LegalSection[] = [
  { id: 'collect', title: '1. 出生信息与对话' },
  { id: 'use', title: '2. 请求 AI 时发送什么' },
  { id: 'share', title: '3. 访问统计、日志与限流' },
  { id: 'security', title: '4. 信息安全' },
  { id: 'rights', title: '5. 你的权利' },
  { id: 'cookies', title: '6. 浏览器存储与清理' },
  { id: 'minors', title: '7. 未成年人' },
  { id: 'changes', title: '8. 政策更新' },
];
export default function PrivacyPage() {
  return <LegalLayout title="隐私政策" updated="2026年12月27日" sections={SECTIONS} other={{ href: '/terms', label: '服务条款' }}>
    <h2 id="collect" className="scroll-mt-24">1. 出生信息与对话</h2>
    <p>排盘在浏览器中完成；填写的出生信息和排出的命盘保存在本次打开的浏览器标签页（sessionStorage）中，刷新页面可恢复，关闭标签页后清除。AI 解读结果与追问对话按话题保存在你自己浏览器的 localStorage 中（只在你的设备上，不上传、不存放在本站服务器），以出生信息的哈希值区分命盘，键名不含姓名和出生地点，最多保留最近 20 张盘的结果；之后再排同一张盘时可直接看到。请勿输入不必要的身份、联系方式等敏感信息。</p>
    <h2 id="use" className="scroll-mt-24">2. 请求 AI 时发送什么</h2>
    <p>结果页在本机没有已保存的整盘解读时会自动请求 AI；点击解读话题、解读按钮、提问或开始合盘时，也会提交所需命盘和问题。仅点击宫位或星曜查看简介不会调用 AI。本站服务端将出生日期、性别、时辰及其是否已知、星曜宫位、所选年份与大限、最近对话整理为文本，发送给当前启用的 AI 供应商生成回复。默认供应商为 DeepSeek。合盘追问还会带上原报告摘要。服务端不主动发送称呼、出生城市或经度；但你在问题中写出的个人信息可能随对话发送。</p>
    <p>本站 AI 接口没有将命盘及对话持久存入数据库的实现。各服务商依其自身政策处理请求，请参阅 <a href="https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html" rel="noopener noreferrer">DeepSeek 隐私政策</a>及 <a href="https://opencode.ai/legal/privacy-policy" rel="noopener noreferrer">OpenCode 隐私政策</a>。浏览器会在内存中缓存最近成功的回答，避免同一问题重复请求；各话题的解读另保存在 localStorage 中，可在浏览器设置中清除。</p>
    <h2 id="share" className="scroll-mt-24">3. 访问统计、日志与限流</h2>
    <p>在 Vercel 托管环境中，页面加载 Vercel Analytics 与 Speed Insights（其他运行环境不加载其专用端点），用于访问统计和性能测量，可能处理页面路径、设备/浏览器及性能数据。托管平台还可能按其配置处理网络请求日志（包括 IP、路径、状态码等）。本站应用未主动记录命盘或对话日志，无法据此承诺第三方日志的具体保存期限。</p>
    <h3>访问记录</h3>
    <p>为统计访问量与排查问题，本站记录访问时间、IP 地址、访问的页面路径（不含生辰等查询参数）、来源页（不含查询参数）、浏览器标识，以及由 IP 推断的大致地区（国家、省、城市）。访问记录不与生辰信息或解读内容关联，保留 {VISIT_RETENTION_DAYS} 天后自动删除，不出售、不用于广告。系统日志只记录服务状态、耗时与用量，不含用户信息。</p>
    <p>为防止滥用，AI 接口以请求 IP 的 SHA-256 摘要进行每分钟、每日计数。配置 Upstash Redis 时将摘要键与短期计数发送给 Upstash，不发送命盘和对话；未配置时只作服务器实例内存计数。计数按短期窗口过期。</p>
    <h2 id="security" className="scroll-mt-24">4. 信息安全</h2>
    <p>生产环境应使用 HTTPS；AI 密钥仅留在服务端，接口限制输入大小、来源与频率。任何网络传输都存在风险，请仅在获得对方同意后提交其出生信息。</p>
    <h3>账号与登录</h3>
    <p>注册时以邮箱验证码验证邮箱归属并设置密码，之后用邮箱与密码登录。本站保存你的邮箱地址、账号创建与最近登录时间、登录会话记录（令牌仅保存哈希），以及密码的加盐哈希（scrypt，服务器不保存密码原文，也无法还原）。验证码仅保存哈希、10 分钟内有效，发送记录（含请求 IP 的哈希摘要）用于限流并在一天后清理；密码登录的尝试记录（邮箱与请求 IP 的哈希摘要、成功与否）用于防止暴力破解，同样定期清理。验证码邮件由 Resend 发送，该服务会处理收件邮箱与邮件内容。账号数据不与生辰信息或解读内容关联。</p>
    <h2 id="rights" className="scroll-mt-24">5. 你的权利</h2>
    <p>可在浏览器设置中清除本站数据。当前未提供个人数据导出入口，命盘与 AI 解读结果仅保存在你自己的浏览器中。</p>
    <h2 id="cookies" className="scroll-mt-24">6. 浏览器存储与清理</h2>
    <p>当前页面使用 sessionStorage（tianjipan-chart）在本次标签页内保留排盘表单与命盘，并使用 localStorage 保存主题偏好（ziwei-theme）、是否关闭首次阅读引导（tianjipan-result-guide-v1），以及各话题的 AI 解读结果（键名以 tianjipan-ai-topics-v1 开头，最多保留最近 20 张盘的 AI 解读）。登录后本站会设置一个仅用于保持登录状态的 cookie（tjp_session，HttpOnly，30 天有效，退出登录即失效）；没有用于保存命盘的本站 cookie。旧版本使用者可能有残留数据；可以在浏览器设置中清除本站存储。禁用浏览器存储不影响本次排盘，但主题和引导偏好可能不能记住。</p>
    <h2 id="minors" className="scroll-mt-24">7. 未成年人</h2>
    <p>本站面向成年用户；未成年人应在监护人同意下使用，不得将解读用于重大人生决策。</p>
    <h2 id="changes" className="scroll-mt-24">8. 政策更新</h2>
    <p>数据处理方式变化时将在此页更新说明；新增服务的数据处理将另行说明。</p>
  </LegalLayout>;
}
