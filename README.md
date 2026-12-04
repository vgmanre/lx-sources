# 拾光音乐 LX 音源合集

本仓库托管 [拾光音乐（Timbre）](https://github.com/vgmr-99/sgmusic) 可用的 LX 音源脚本，通过「在线导入」直接粘贴链接即可使用。

> 仅供学习与技术交流。脚本不存储、不分发任何媒体文件，取流结果版权归各平台权利人。请遵守当地法律法规与平台服务条款。

## 脚本清单

### 1. 拾音整合（推荐）

**文件**：`shiyin-integrated.js`（v1.1.0）

**架构**：主通道直连（实测最快）+ musicdl 精选备用池，并发竞速，首个成功即返回。

| 平台 | 主通道 | 备用池 |
|---|---|---|
| QQ 音乐 | 星海 Web（~115ms） | vkeys / 星海后端 / lxmusic / mikus / haitangw / 317ak |
| 网易云 | 星海 Web | GD / 星海后端 / lxmusic / mikus / haitangw / rxtool / ffapi |
| 酷狗 | 星海 Web（需 hash） | 星海后端 / baka / 90svip / tom / haitangw |
| 酷我 | 酷我 mobi（~139ms） | 星海 Web / 星海后端 / haitangw / lxmusic / xcloudv / nxinxz |
| 咪咕 | 星海 Web | 星海后端 / lxmusic / haitangw / mikus |

**特性**：6 小时 URL 缓存、星海令牌自动续期（4 分钟 TTL + 403 刷新）、三级域名容灾、音质自动降级。

### 2. 桥接音源（自建服务版）

**文件**：`bridge-source.js`

连接自建 musicdl 桥接服务（需自行部署服务端），适合有服务器、追求 musicdl 全通道兜底的场景。详见桥接服务文档。

## 导入方式

### 方式一：jsDelivr CDN（推荐，全球加速）

```
https://cdn.jsdelivr.net/gh/<你的用户名>/lx-sources@main/shiyin-integrated.js
```

### 方式二：GitHub Raw

```
https://raw.githubusercontent.com/<你的用户名>/lx-sources/main/shiyin-integrated.js
```

### 操作步骤

1. 拾光音乐 → **设置** → **LX 音源**
2. 点击 **在线导入**，粘贴上面任一链接
3. 确认导入 → 点 **测试** → 选平台验证返回链接
4. 启用即可

> 导入时脚本名会取 URL 末段（`shiyin-integrated.js`），便于在列表中识别。

## 更新脚本

替换仓库里的 `.js` 文件后：

- **Raw 地址**：立即生效
- **jsDelivr**：有 CDN 缓存（约 12 小时），想立即生效可在链接里加版本号：
  ```
  https://cdn.jsdelivr.net/gh/<用户名>/lx-sources@<commit或tag>/shiyin-integrated.js
  ```

## 常见问题

**Q: 导入报「下载失败」？**
检查仓库是否 **public**；Raw 链接是否直接指向 `.js` 文件（不是 GitHub 页面地址）。

**Q: 测试时某平台失败？**
第三方聚合接口可用性随时波动。脚本会自动切换备用通道，全部失败时错误信息会列出每个通道的失败原因。

**Q: QQ 音乐播不了？**
QQ 依赖星海 Web 通道（当前最稳定）。若该通道故障，脚本会自动降级到 vkeys 等备用通道。

## License

脚本代码仅供学习交流，不含任何音乐数据。第三方接口的使用请遵守其各自条款。
