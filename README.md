# 编程可视化教学平台

React + Rust/WASM 编程学习应用。提供课程、积木与代码练习、真实执行轨迹、逐步回放、算法与内存观察、复习和学习笔记导出。

## 启动

在 Windows PowerShell 7 中运行：

```powershell
pwsh -NoProfile -File scripts/setup.ps1
pwsh -NoProfile -File scripts/task.ps1 ci
pwsh -NoProfile -File scripts/task.ps1 build
pwsh -NoProfile -File scripts/task.ps1 dev
```

也可使用根目录的 `启动项目.bat`。工具版本由项目配置固定；安装的依赖与工具保存在本机，不进入仓库。

## 功能与边界

- 前端消费 Rust 解释器的真实轨迹，支持前进、后退、暂停和重播；不运行用户原生程序。
- C、Python、Java、C++、Rust、MySQL、C#、Go、Kotlin 课程和受支持的 C/C++ 案例按各自解释器子集执行。复杂算法案例使用独立的 C++ 算法入口。
- C 课程按《C Primer Plus》第6版组织为17章、404个学习小节。A/B附录仅供参考；在正文中滚动到页末后自动记录小节完成，练习可独立进入并通过真实测试判定。同日重复阅读只计一次，跨日复习计入当天目标，首次奖励不重复发放。阅读例子保留完整代码，只讲解本节关键点。
- 从「Python 课程」进入81篇文章或打开 Python 工作台。标为可运行的示例和12道课程练习由 Python Rust/WASM 执行，阅读示例可以展开自检解析。受支持的程序可在代码与 Blockly 积木之间切换并显式应用积木修改。练习可保存草稿、查看判题复盘，也可按当前步骤下载本机快照和笔记。
- 从「Java 课程」进入 56 篇文章，或在 Java 工作台输入带 `public static void main(String[] args)` 的单文件程序。可运行示例和 12 道练习通过浏览器中的 Java Rust/WASM 解释器执行，练习使用四组固定测试。工作台支持整数、布尔值、字符串、受限的静态方法、一维数组、数据对象和读取虚拟输入的 Scanner。课文标记了反射、线程、文件等只供阅读的内容。
- Java 工作台可切换受支持的 Blockly 积木、设置源码断点、查看变量和对象、回放本次运行及导出选定步骤的 JSON、PNG、Markdown 或 ZIP。Java 与 Python 分别保存草稿、阅读及判题复盘。
- 从「C++ 课程」查看 4 篇、18 章的完整目录，或在 C++ 工作台运行受支持的单文件 `int main()` 程序。12 个示例和 12 道四组练习由浏览器中的 C++ Rust/WASM 解释器执行。C++20 教学子集覆盖整数和标准流、函数、受限数组与指针、`int&` 参数和简单公开聚合类。模板、继承、STL 等内容可阅读及自检。工作台提供 Blockly、源码断点、可逆回放和 JSON、PNG、Markdown、ZIP 导出。C++ 草稿、阅读及判题复盘按课包保存在当前浏览器。
- 从「Rust 课程」查看《Rust 权威指南》的20章与5附录、388个正文节点。299个学习小节含287个阅读例与自检、12个可运行例及12道四组练习。Rust 2018教学子集支持 `fn main()`、i32与bool、控制流、函数与递归、固定整数数组的复制和修改、String移动/克隆/按值传参，以及直接函数实参的共享或可变借用。工作台使用虚拟标准输入，展示绑定、对象、所有权、活动借用、调用栈和可逆轨迹，支持断点、白名单积木和四种步骤导出。结构体、枚举、泛型、trait、Cargo多文件工程、文件、网络、线程和宏等内容按课文标识阅读，不在受限解释器中运行。Rust阅读、草稿和判题记录独立保存在当前浏览器。
- 从「MySQL 课程」查看17章、374个正文节点，300个学习小节含288个阅读例及自检、12个可运行例和12道四组练习。SQL 工作台在输入区旁显示教学数据库的表结构与行数据，运行后展示真实结果及数据库变化，可逐步前进或倒放。MySQL 8.0教学子集支持INT/VARCHAR、NULL、筛选、排序、连接、分组和精确聚合、表约束、数据增删改及事务；AVG仅支持直接投影。工作台不接入Blockly。SQL与完整教学会话可一起保存为本地草稿，读取草稿不会恢复旧执行结果。课程中的安装、权限、视图、存储程序、备份等原生服务器功能按标识阅读，不在教学执行器中运行，也不连接外部数据库。
- 学习进度、奖励和偏好保存在当前浏览器。没有账号、云存档或多人协作。
- 在学习首页切换九门课。目录会接着最近读过的小节寻找下一节，到达末尾后回到尚未完成的小节。九门课共有 3,138 个学习小节，阅读、自检、运行示例和判题各有标识。
- C#、Go 和 Kotlin 各有 20 个分步入口。可先预测输出，再修改源码或输入，运行后逐步查看变量和输出。只运行每门课标出的教学子集，不支持任意工程、第三方包或系统访问。保存草稿、运行和通过判题分别记录，单步通过不会直接完成整件作品。
- 「练习」提供 142 道教材题，可按语言和通过情况筛选。C 有 44 道，Python、Java、C++、Rust、MySQL 各 12 道，Go 有 14 道，C# 和 Kotlin 各 12 道。分步操作、作品阶段和复盘不另计为教材题。
- C、Python、Java、C++、Rust、MySQL 的代码输入区提供关键字、字符串、数字和注释着色，以及教学子集的关键字、常用函数和当前文档标识符提示。按 Ctrl+Space 打开提示，使用方向键选择，Enter 或 Tab 接受；先按 Escape 再按 Tab 可以离开编辑器。输入提示不会扩大解释器实际支持范围。C++ 和 Rust 示例修改后也有离开保护，可复制到自由工作台保存。
- 首次进入执行页面时先下载并校验当前引擎，页面会明确显示加载状态；完成后才打开工作区，失败可重试，离开页面会取消准备。此时尚未运行程序，也不会记录学习完成或奖励。程序开始执行后仍使用原有的1000毫秒截止，不因网络加载流程而放宽；首次加载时间受网络影响，不能视为程序执行耗时。
- 在「设置 → 本地数据」下载完整已保存档案的本地备份。如果课程资源暂时无法加载，已有的 DB18 档案仍可只读导出。可导入 DB15 至 DB18 的备份文件。恢复前会校验版本和内容并预览，确认后覆盖当前浏览器档案；恢复失败会保留原档案。备份包含各语言进度和草稿、奖励防重、复习记录、偏好与背景，不包含未保存代码及本次临时快照。临时内容应先保存或单独导出。
- 笔记支持本地 Markdown、PNG、JSON ZIP 导出；不提供 PDF 导出。

从旧档案 DB1—9 首次切换至《C Primer Plus》课程时，按 C 课程首次启用规则重建学习档案，有效的主题、头像和背景等非学习偏好保留。DB10—17 升级至 DB18 时保留已有学习记录、奖励、草稿与偏好，并补充缺少的 Python、Java、C++、Rust、MySQL、C#、Go 或 Kotlin 活动及草稿存储。MySQL草稿包含SQL、当前教学表和未结束事务的起点，可在恢复后继续运行。若其他页面阻塞升级，关闭对应页面后重新读取即可。

### 从一节课开始

在本地站点地址后接下表中的路径。建议先猜结果，再运行并用前进、后退找出第一次与预期不符的语句。遇到执行截止时，先检查循环的条件和更新，再缩小输入重试。只有通过校验的步骤才能回放。

| 要做的事 | 入口 |
| --- | --- |
| 从 C 第一次预测开始 | `/#/c6/basics/C01/1` |
| 排查倒计时停不下来的原因 | `/#/c6/basics/C07/4` |
| 开始第一个 C 作品 | `/#/c6/projects/P01.1` |
| 打开 Python 第一项分步活动 | `/#/python/steps/1-1` |
| 进入 Go、C#、Kotlin 的第一步 | `/#/go/example/go-ms-1-3?step=stage.0.0`、`/#/csharp/example/csharp-2-1-3?step=A1`、`/#/kotlin/example/kotlin-lesson-096?step=KT11` |
| 回到教材题库 | `/#/practice` |

C 的十节基础课有 50 个操作和 49 份草稿。第五课的预测与修改共用 score 程序，仍要先做预测。Go、C#、Kotlin 的 60 个分步入口与 38 道教材题共用 94 份草稿，其中 C# 的 A5、B5、C5、D5 分别沿用 J03、J08、J10、J12。

分步课和作品按各自保存提示恢复代码与输入。原有 C 自由工作台只保存源码，本次输入在离开前请另行记录。测试恢复或清除功能时请新建独立的浏览器配置文件，只使用测试数据，保留日常学习档案。

## 静态发布（腾讯云 EdgeOne Pages 国际版）

先完成本机产品构建，再生成不含预压缩重复文件的 EdgeOne 预构建发布目录：

```powershell
pwsh -NoProfile -File scripts/task.ps1 build
pwsh -NoProfile -File scripts/task.ps1 prepare:edgeone
```

GitHub CI 也会执行静态打包，检查入口引用、WASM 文件与响应头配置。生成目录位于 `.artifacts/edgeone-publish`，包含 `public/` 静态产物与 `edgeone.json`（含严格 CSP、Blockly 两条样式哈希、WASM `application/wasm` 类型及缓存策略）。不要直接让云端 Linux 构建环境运行当前依赖固定 Windows 工具的完整构建链；只上传预构建产物，不上传教材、本机档案、QA 页面、截图、日志或凭据。

在 `.artifacts/edgeone-publish` 目录内使用 EdgeOne CLI 发布（或将目录导入 EdgeOne Pages）：

```powershell
cd .artifacts/edgeone-publish
edgeone pages deploy ./public -n <你的项目名>
```

页面采用 `/#/...` 路由，不要把缺失的脚本或课程 JSON 统一改写为首页。域名、协议或端口改变会产生独立的本地学习空间，已有档案可通过「设置 → 本地数据」的备份与恢复迁移。

## 开发与验证

```powershell
pwsh -NoProfile -File scripts/task.ps1 typecheck
pwsh -NoProfile -File scripts/task.ps1 lint
pwsh -NoProfile -File scripts/task.ps1 test
pwsh -NoProfile -File scripts/task.ps1 check:rust
pwsh -NoProfile -File scripts/task.ps1 test:schemas
pwsh -NoProfile -File scripts/task.ps1 check:repository
```

浏览器回归先安装本机 Chrome、Edge 和 Playwright Firefox，再运行：

```powershell
pwsh -NoProfile -File scripts/task.ps1 browser:install
pwsh -NoProfile -File scripts/task.ps1 test:cross-browser
```

完整入口依次运行三浏览器主套件、七套独立解释器和课程检查、四类历史数据迁移、原生 Firefox，以及保留原阈值的性能检查。每次使用独立证据目录，核对源码在测试期间未变化，失败不重试。也可加 `--suite=main`、`engines`、`migrations`、`stock` 或 `performance` 单独运行一组；单组通过不代表完整回归通过。

仅复查执行准备和取消时，可用下列命令。每次运行会使用新目录。换浏览器时也要换标签。

```powershell
$env:TASK_EVIDENCE_LABEL = 'local-' + [guid]::NewGuid().ToString('N')
pwsh -NoProfile -File scripts/task.ps1 test:browser engine-preparation.spec.ts case-preparation-cancel.spec.ts --project=chrome --output=".artifacts/$env:TASK_EVIDENCE_LABEL"
```

正式工作区会在开放操作前准备引擎。性能检查分开测量下载、编译、准备后的首次与再次运行。另在测试服务器上用同一工作区延后引擎准备，复查从未编译状态点击时的原始时限。该对照入口不会进入产品构建。

内部 QA 构建单独挂载保留的执行诊断与复习调度组件，直接使用产品组件、真实解释器和浏览器存储。主套件同时检查现行公开入口；旧 `/reviews` 地址跳转到错题与陌生点。

迁移检查需要本机保留的历史构建；尚未支持 Firefox 的旧版先在 Chrome 中真实完成学习，再将原始物理分区完整读入 Firefox，核对结构与数据全等后检查其实际升级、清除和新课学习。历史构建保持原样，不将此过程称为旧版 Firefox 执行支持。原生 Firefox 使用 `.tools/firefox/core/firefox.exe` 和 `.tools/geckodriver/geckodriver.exe`。性能检查使用现有 Windows 主机采样与本地 HTTPS 证书配置，要求可见浏览器和符合既定条件的显示环境；不满足条件会报告失败，不降低阈值。所有截图、执行原包和报告保存在 `.artifacts/`，不上传仓库。

`content/` 保存课程和案例，`engine/` 保存 Rust 解释器，`web/` 保存前端，`shared/contracts/` 和 `tests/fixtures/` 保存程序与测试实际使用的协议和固定输入。

构建核对源码输入和 WASM 哈希，不依赖历史交接、截图或测试日志。历史发布元数据保留既有程序与机器协议的稳定身份，不会恢复已清除的学习档案，也不代表本次重新执行过历史验收。修改构建输入后，运行 `lock:build` 更新输入清单，再执行相应检查。

## 目录结构

仓库按功能划分为以下目录：

- `web/`：前端应用（React + TypeScript + CodeMirror + Blockly），`web/dist/` 为本地构建输出。
- `engine/`：九种语言（C、Python、Java、C++、Rust、MySQL、C#、Go、Kotlin）与算法/内存观察的 Rust/WASM 解释器引擎。
- `content/`：九种语言的课程内容、案例、练习及构建输入源码锁（`content/build/source-lock.json`）。
- `shared/`：共享 JSON Schema 协议与固定测试样例输入。
- `scripts/`：环境检查、WASM/课程构建、质量验证与 EdgeOne 静态发布打包脚本。
- `tests/fixtures/`：仅保留构建与 Rust 引擎编译校验必需的最小 JSON 输入；本机前端单元测试与 Playwright 浏览器测试代码由 `.gitignore` 阻止上传仓库。
- `docs/`：公开项目文档（如需求规格说明书与仓库规范）。
- `参考教材/`、`项目文档/`：仅保留在本机的参考教材 PDF 与研发过程文档，由 `.gitignore` 阻止上传仓库。

## 仓库范围

GitHub 只保存产品源码、依赖锁定、必要协议与构建/引擎校验所需的最小输入、构建配置和使用说明。AI 技能、测试代码套件、缓存、交接、任务包、进度台账、临时设计稿、截图、日志、教材 PDF 和一次性工作脚本留在本机，由 `.gitignore` 及 CI 检查阻止再次上传。
