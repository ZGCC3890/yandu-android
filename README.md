# 研读 · YanDu

研读是为 Android 平板横屏设计的考研英语阅读练习册。它收录 2004–2026 年的 92 篇阅读、460 道题。左栏读原文，右栏作答；遇到生词，可以把这个词在原文中的中文释义收进单词表，稍后单独复习。

**[下载最新版 APK](https://github.com/ZGCC3890/yandu-android/releases/latest)** · Android 8.0 或更高版本，建议使用已更新的 Android 系统 WebView。已有正式版的用户可直接覆盖安装，保留练习进度、单词和翻译缓存。

![首次作答时可以双击标词，原文和选项独立保存高亮](docs/first-attempt.jpg)

## 做一篇真题

1. 从「年份目录」打开试卷，用顶部 A–D 标签切换当年的四篇阅读。左右两栏都可独立滚动，切换篇目会保留作答。
2. 点右侧选项作答。「交卷批改」按当前篇的 5 道题计分，逐题显示作答结果和参考答案。
3. 在「正确率总览」查看各年的答对题数、已交篇数和正确率。每篇取最近一次交卷成绩；重做时，上次成绩会保留到下次交卷。

![交卷后的逐题批改](docs/reader.jpg)

## 查词和翻译

在「翻译与更新」填入自己的 DeepSeek API Key。密钥由 Android Keystore 加密保护；应用直接向 DeepSeek 请求翻译。全文请求包含当前文章，查词和划句请求包含选文及其上下文。费用由该 Key 对应的 DeepSeek 账户承担。翻译使用 `deepseek-flash`。[DeepSeek API 文档](https://api-docs.deepseek.com/)

双击原文、题干或选项中的单词可高亮，再双击同一处可取消。答题或重做时，从一个单词向左或向右拖动可高亮一行，长按后拖动可跨行标记。松手保存，再划过一段已全部高亮的文字可取消该段标记。直接上下滑动可以翻页。标记随篇目保存在本机，交卷前后都可以修改。

交卷后，单击单词可查看语境义，长按并拖动可翻译句段。「对照译文」可展开逐段翻译。点击「开始重做」会收起本篇译文并锁定全文、查词和划句翻译，再次交卷后解锁。已获取的译文缓存在本机，再次查看可直接读取。做题、批改和复习已收藏的词均可离线使用。

## 启动检查更新

在「翻译与更新 → 设置 GitHub 授权」填入自己有权访问本仓库的 fine-grained token。选择本仓库并授予 `Contents: Read-only` 即可。授权保存在本机，使用 Android Keystore 加密。授权后，每次打开应用或从后台返回时，研读都会向 GitHub 查询最新正式 Release，按数字对比已安装版本和发布标签。发现新版会提示打开 GitHub 下载 APK。私有仓库的下载页面需要在浏览器中登录有权访问的账号。也可在设置中手动检查、更换或清除授权。[GitHub Release 接口说明](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)

## 单词表复习

在单词释义旁点「添加到单词表」，新词会进入「未复习」。同一拼写只占一张卡，大小写变体合并；从不同上下文收藏的不同释义会保留在同一张卡上。

主界面的「单词表复习」默认从全词库随机抽词。先看英文，点「显示中文」核对，再用「不记得」「模糊」或「记得」标记并进入下一词。也可以点上方的单个词库，集中复习。

| 全词库抽取来源 | 各组有词时，每 20 次抽取 |
| --- | ---: |
| 未复习 + 不记得 | 12 次（60%） |
| 模糊 | 5 次（25%） |
| 记得 | 3 次（15%） |

卡片随机排列，组内优先抽这一轮尚未出现的词。某组为空时，空出的名额优先给「未复习 + 不记得」；这组也为空时，从其余有词的库中抽取。「词库列表」按库列出英文和中文，可将词移到其他库或移除。

![显示中文后的复习卡](docs/review.jpg)

## 从源码构建

项目使用 Java、Android 系统 WebView 和本机 SQLite。题库、界面和样式都随 APK 打包。构建脚本用 Python 标准库调用 Android SDK 工具。

准备 Python 3.10+、JDK 21、Android SDK Platform 36 和 Build-Tools 36.0.0。设置 `JAVA_HOME` 和 `ANDROID_HOME` 分别指向 JDK 和 SDK 根目录。在仓库根目录运行：

```sh
python build.py
```

调试包生成在 `build/YanDu-1.4.0-debug.apk`。连接已启用 USB 调试的平板后，可执行 `adb install -r build/YanDu-1.4.0-debug.apk`。自行构建的调试包和 GitHub 正式版使用不同签名；为保留已有数据，正式版用户请使用 Release 提供的 APK 更新。

使用自己的签名发布时，设置以下环境变量，再运行 `python build.py --release`。正式包生成在 `build/YanDu-1.4.0.apk`。

| 环境变量 | 内容 |
| --- | --- |
| `YANDU_KEYSTORE` | 签名密钥库的路径 |
| `YANDU_STORE_PASS_FILE` | 仅含密钥库密码的本地文件路径（私钥和库使用同一密码） |
| `YANDU_KEY_ALIAS` | 密钥别名，默认 `reader` |

## 题源与许可

2004–2009 年采用英语分卷前的全国统考试卷，2010–2026 年采用英语一。收录范围为阅读理解 Part A，每年 4 篇、每篇 5 道。2004 年保留原卷第 41–60 题的编号，参考答案已与中国教育在线核对。[2004 年答案](https://kaoyan.eol.cn/fu_xi/yingyu/201209/t20120912_842964.shtml)

2004–2025 年的试题与选项依据结构化题库整理，2026 年依据懒笔记整理并与启航参考答案核对。[Structured-Kaoyan-English](https://github.com/LIziak112/structured-kaoyan-english/tree/ce0e9ac7c48e74738ffaeb04ff7033e69ea314c9) · [2026 年整卷](https://english-exam.lazynote.cn/kaoyan/paper/2026-english-one/) · [启航 2026 年参考答案](https://19654776.s21i.faiusr.com/61/ABUIABA9GAAgyKeiygYotMDj1Ac.pdf)

参考答案与应用内的选项顺序对应。两个题目的教辅答案存在分歧，应用在交卷后给出说明：2009 年第 34 题按 C 计分，2023 年第 33 题按 A 计分。

应用代码采用 [MIT 许可](LICENSE)。真题原文、选项及第三方材料的权利归原权利人；上游数据的条款见[题库许可说明](docs/structured-kaoyan-license.md)。
