# 耳畔歌词 · EchoMusic 桌面歌词插件

[![Latest release](https://img.shields.io/github/v/release/aresthunder-ai/EarLyricPlugin?label=release)](https://github.com/aresthunder-ai/EarLyricPlugin/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/aresthunder-ai/EarLyricPlugin/total)](https://github.com/aresthunder-ai/EarLyricPlugin/releases)

透明悬浮桌面歌词浮窗（基于「竖幅歌词」vertical-lyric-scroll 修改）：支持透明 / 纯色 / 玻璃三种背景，竖排与横排自由切换，可与原版同时安装互不干扰。

> 这是 **EchoMusic 普通桌面插件版**（悬浮窗）。需要 Xbox Game Bar 小组件版（独占全屏游戏覆盖层）的请另见对应项目，本仓库不包含。

## 下载安装

1. 打开 [Releases](https://github.com/aresthunder-ai/EarLyricPlugin/releases/latest)，下载最新的 `EarLyric-Plugin-v<版本>.zip`。
2. 解压得到 `vertical-lyric-scroll-clear` 文件夹，放到 EchoMusic 的插件目录：
   `%APPDATA%\echo-music\plugins\`（即 `C:\Users\<用户名>\AppData\Roaming\echo-music\plugins\`）。
3. 重启 EchoMusic，在「插件管理」里启用「耳畔歌词」。
4. 打开插件设置页调整排版、颜色、背景、固定位置等（设置入口在插件管理里的「设置」）。

也可以从源码安装：把本仓库的 `manifest.json`、`index.js`、`scroll.js`、`scroll.css`、`icon.svg` 放到 `%APPDATA%\echo-music\plugins\vertical-lyric-scroll-clear\` 即可。

**要求**：EchoMusic ≥ 2.2.7-beta.9，Windows。

## 功能

- **背景设置**：三种模式可选 ——
  - 透明：完全无底色，只保留带描边的歌词文字；
  - 纯色：自定义背景色（8 组预设 + 取色器）、不透明度、圆角；
  - 玻璃：半透明底色 + 背景模糊（`backdrop-filter: blur`，0–40px 可调）+ 细描边与内高光，模糊度、不透明度、圆角均可调。
- **文字自适应**：有背景时按背景色亮度自动决定深 / 浅文字与描边色；透明时跟随应用外观。
- **歌词配色（已唱 / 未唱分开设置）**：已唱颜色默认自动取应用强调色 MSN。
