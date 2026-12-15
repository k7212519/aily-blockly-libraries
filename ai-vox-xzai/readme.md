# Xiaozhi AI

Xiaozhi AI for Arduino is based on the AI ​​Vox voice interaction engine support library and is suitable for ESP32 and ESP32S3 development boards.

## Library Info

| Field | Value |
|-------|-------|
| Package | @aily-project/lib-esp32-xzai |
| Version | 0.0.9 |
| Author | 笨笨熊 |
| Source | https://dcnmu33qx4fc.feishu.cn/docx/Lpy7dfEYAo04PzxJNI0ceTj5nxg |
| License | Original license |

## Supported Boards

ESP32

## Description

Xiaozhi AI for Arduino is based on the AI ​​Vox voice interaction engine support library and is suitable for ESP32 and ESP32S3 development boards.

## Quick Start

1. Enable `@aily-project/lib-esp32-xzai` in Aily Blockly.
2. Add the library blocks, initialize hardware in `arduino_setup()`, then use read/write blocks in `arduino_loop()`.

## 控制 → 主动发送消息

配置网络、启动并激活小智后，将「主动发送消息」放在按键单击事件中，例如发送「请告诉我今天是星期几」。可以直接接文本、变量、数字或格式化时间。无需额外放置「唤醒ESP32-AI」或添加延时。

待命时引擎自动连接，收到服务器的 `hello` 后带上当前会话 ID 发送。聆听时直接发送，说话时会中止上一轮播报再发送。积木立即返回，后续积木可以继续执行。

传感器触发时，建议仅在条件从假变为真时发送一次。待发队列最多容纳 4 条消息，合并相邻的相同待发消息。最近一条消息在回复结束前最多去重 15 秒。断线时清空待发消息，避免旧指令进入新会话。

串口出现 `[Xzai] Chat text sent via WebSocket` 表示设备已写出消息。若小智没有回应，先用「你好小智」和普通问题分别测试。[小智 WebSocket 协议](https://github.com/78/xiaozhi-esp32/blob/main/docs/websocket.md) 将 `listen/detect` 定义为唤醒检测，任意文本对话需要服务端支持。串口中的 `Chat text not sent` 后面会说明激活、连接或会话错误。

## 状态与激活 → 当前时间

在「小智AI → 状态与激活」中使用任意时间积木，设备连上 Wi-Fi 后就会在主循环中启动后台校时。首次校时需要网络允许访问 NTP 服务器（UDP 123）。校时后短时断网仍可读取北京时间（UTC+8）。

| 积木 | 返回值 | 时钟未就绪时 |
| --- | --- | --- |
| 获取北京时间的〔年〕 | 下拉选择年、月、日、小时（0–23）、分钟或秒，返回数字 | 0 |
| 获取北京时间 格式〔YYYY-MM-DD HH:mm:ss〕 | 按格式返回文本，例如 `2026-12-15 09:05:03` | 空文本 |
| 小智AI 时间已就绪 | 设备系统时钟是否已有有效日期 | 假 |

格式可改为 `YYYY年MM月DD日`、`HH:mm:ss` 或 `yyyy-MM-dd HH:mm`。月份用大写 `MM`，分钟用小写 `mm`。

建议在主循环中用「如果 小智AI 时间已就绪」包住读取和显示操作。AI 激活与校时各自完成，事件回调中不要阻塞等待。无需把时间写回 ESP32Time，也无需再加 28800 秒。
