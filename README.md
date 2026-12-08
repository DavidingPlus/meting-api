# Meting-API

https://meting-api-omega.vercel.app/test

## Feature

- js实现
- 插件系统，易于编写新接口及音源

## 进度

|               | server参数名称 | 图片 | 歌词 | url | 单曲/song | 歌单/playlist | 歌手/artist | 搜索/search |
| ------------- | -------------- | ---- | ---- | --- | --------- | ------------- | ----------- |--------- |
| 网易云        | netease        | √    | √    | √   | √         | √             | √           |√         |
| 网易云 + GD   | netease_gd     | √    | √    | √   | √         | √             | √           |√         |
| qq音乐        | tencent        | √    | √    | √   | √         | √             | ×           |×         |

### 网易云歌单 + GD 播放链接

`netease_gd` 沿用网易云的歌曲 ID、歌单（前 200 首）、歌曲信息、封面、歌词、歌手和搜索接口，仅在获取播放链接时调用 [GD 音乐台](https://music.gdstudio.xyz)。无需配置网易云账号 Cookie 或 GD API Key。

固定歌单地址如下，将 `歌单ID` 替换为网易云歌单 ID：

```text
https://你的Meting域名/api?server=netease_gd&type=playlist&id=歌单ID
```

返回列表中的音频地址仍是本站 `/api?server=netease_gd&type=url&id=歌曲ID`，播放时才解析 GD 的临时外链。每次重新请求歌单都会读取网易云的当前列表；已经打开的播放器需要重新加载列表才能反映歌单增删和排序。

播放器接入时，将音源参数 `server` 设为 `netease_gd`，`type` 设为 `playlist`，`id` 使用网易云歌单 ID。

GD 仅在服务端调用，音质请求固定为 320 kbps，实际音质取决于上游。成功解析的外链缓存 60 秒，空结果及错误缓存 15 秒；相同歌曲的并发解析会合并。每个进程最多向 GD 发起 50 次解析请求 / 5 分钟，达到限制返回 `503` 和 `Retry-After`。多进程或多个容器共用出口 IP 时，此计数不会跨进程共享。

GD 未返回音频链接时返回 `403`，网络、响应或上游服务异常返回 `502`（上游 `429` 转为 `503`），超时 15 秒返回 `504`。不自动回退到网易云试听链接。进程重启会清空缓存和限流计数，不能保证 GD 对所有歌曲都提供完整音频。

音频由浏览器直接访问 GD 返回的上游地址，本站不转发音频文件。HTTP 音频外链会转换为 HTTPS，避免 HTTPS 页面请求混合内容。请保留 GD 来源标注，并遵守 [GD API 文档](https://music-api.gdstudio.xyz/api.php)中的使用条件和访问频率限制。

## 地区限制

### 部署在国外

| 客户端/浏览器访问地区 | 国内 | 国外 |
| --------------------- | ---- | ---- |
| 网易云                | √    | √    |
| qq音乐                | √¹   | ×    |


### 部署在国内

| 客户端/浏览器访问地区 | 国内 | 国外 |
| --------------------- | ---- | ---- |
| 网易云                | √    | √    |
| qq音乐                | √    | ×    |


¹使用jsonp，**需要替换前端插件**， https://cdn.jsdelivr.net/npm/meting@2.0.1/dist/Meting.min.js => https://cdn.jsdelivr.net/npm/@xizeyoupan/meting@latest/dist/Meting.min.js , or 
https://unpkg.com/meting@2.0.1/dist/Meting.min.js => https://unpkg.com/@xizeyoupan/meting@latest/dist/Meting.min.js

More info https://github.com/xizeyoupan/MetingJS

## 参数配置
以下参数均由环境变量配置

- OVERSEAS
  用于判断是否部署于国外。设为1会启用qq音乐的jsonp返回，同时需要替换[前端插件](https://github.com/xizeyoupan/MetingJS)，能实现国内访问国外api服务解析qq音乐。部署在国内不用设置这个选项。当部署到vercel上时，此选项自动设为1。
- PORT
  api监听端口，也是docker需要映射的端口。默认3000
- UID
  用于docker，默认1010
- GID
  用于docker，默认1010

## 部署

部署 Meting-API 需要基本的计算机编程常识，如果您在部署过程中遇到无法解决的问题请到 issues 向我们提问，我们会尽快给您答复。

如果部署成功，在你的域名后拼接上`/test`，理论上出现类似下图数据：

![](assets/test.png)

### 手动部署

需要克隆项目到本地，Node.js 版本 >=18.12，包管理器使用 pnpm 10.33.0。

```powershell
npm install --global pnpm@10.33.0
pnpm install
```

构建和测试：

```powershell
pnpm build:all
pnpm test
```

`pnpm test` 通过 Vitest 运行全部测试，包含 GD 模拟测试及网易云、QQ 音乐、GD 的真实接口检查。

GitHub Actions 环境（`GITHUB_ACTIONS=true`）仅跳过 GD 播放链接的真实联网请求，因为 GD 可能拒绝 runner 的访问；GD 模拟测试、网易云歌单读取及其他音源的真实检查仍正常执行。本地 `pnpm test` 默认保留 GD 的真实音频解析检查。

本地 GD 真实检查覆盖歌单读取和示例歌曲的 HTTPS 音频重定向，不下载或验证完整音频。遇到 `502` / `504` 时，输出失败响应正文，等待 16 秒让错误缓存过期后再试，最多请求 3 次；持续失败仍使测试命令以非零状态退出。限流或歌曲不可用等其他响应直接报错，不继续重试。

#### Node

`pnpm start:node`

<details>

<summary>Deprecated</summary>

#### Deno

先执行 `pnpm build:all`，再执行 `pnpm start:deno`。

或者直接下载action中的文件运行。

</details>

### Docker部署

官方 Docker 镜像仅提供 `linux/amd64`，适用于 x86-64 Linux 环境；不提供 ARM 架构镜像。

本仓库通过 GitHub Actions 将镜像发布到 GHCR。推送 `v*` 标签时发布对应版本标签，并更新 `latest`；每次发布还会生成一个包含提交 SHA 的标签。

首次发布的镜像默认可能是私有的，需要在 GitHub Packages 中将其设为公开，或在服务器上先登录 GHCR。镜像发布后，在服务器上拉取：

```
docker pull ghcr.io/davidingplus/meting-api:latest
```

然后运行 Meting-API 即可

```
docker run -d --name meting --restart unless-stopped -p 3000:3000 ghcr.io/davidingplus/meting-api:latest
```

部署在海外时，在 `docker run` 中添加 `-e OVERSEAS=1`；国内部署不要设置此变量。启动后访问 `http://服务器地址:3000/test` 检查服务，并实际测试音乐播放。

### 部署到vercel

比较出名，提供的域名被阻断，使用自有域名后速度尚可。冷启动速度一般。

<a href="https://vercel.com/import/project?template=https://github.com/xizeyoupan/Meting-API"><img src="https://vercel.com/button" height="36"></a>

一直下一步即可。

<details>

<summary>Deprecated</summary>

### Deno Deploy

类似Cloudflare Workers，但提供的域名未被阻断，使用Deno为runtime。

fork本项目后新建一个[project](https://dash.deno.com/projects)，首先在设置中加一个Environment Variable，名称是OVERSEAS，值为1。接着link到你自己的项目，部署方式选action，Deno Deploy 的 project 的 name 需要与你自己的yml中设置的吻合。

```yml
        uses: denoland/deployctl@v1
        with:
          project: meting #这里要改成你的Deno Deploy的project的name
          entrypoint: deno.js
```

接着在actions/publish/run workflow中勾选Deno即可。

</details>

## 杂项

### 反向代理

使用用nginx，让请求 `http://localhost:8099/meting` 的流量全部转发到 `http://localhost:3000` ，不能这么写：

```
   server {
      listen       8099;
      server_name  localhost;

      location /meting/ {
         proxy_pass http://localhost:3000/;
      }
   }
```

正确写法：

- nginx

   ```
   server {
      listen       8099;
      server_name  localhost;

      location /meting/ {
         proxy_pass http://localhost:3000/;
         proxy_set_header X-Forwarded-Host $scheme://$host:$server_port/meting;
      }
   }
   ```

- caddy
  
  ```
   http://localhost:8099 {
         handle_path /meting* {
                  reverse_proxy http://localhost:3000 {
                        header_up X-Forwarded-Host {scheme}://{host}:{port}/meting
                  }
         }
   }
  ```

### SSL证书

在上面基础上改动即可。

- nginx
  ```
      server {
        listen       8099 ssl;
        server_name  localhost;

        ssl_certificate     ../server.crt;  # pem文件的路径
        ssl_certificate_key  ../server.key; # key文件的路径
        ssl_session_timeout 5m;
        ssl_ciphers ECDHE-RSA-AES128-GCM-SHA256:ECDHE:ECDH:AES:HIGH:!NULL:!aNULL:!MD5:!ADH:!RC4;
        ssl_protocols TLSv1.2 TLSv1.3;
        ssl_prefer_server_ciphers on;

        location /meting/ {
            proxy_pass http://localhost:3000/;
            proxy_set_header X-Forwarded-Host $scheme://$host:$server_port/meting;
        }
      }
  ```

- caddy
  ```
   https://localhost:8099 {
      tls ./server.crt ./server.key
      handle_path /meting* {
         reverse_proxy http://localhost:3000 {
            header_up X-Forwarded-Host {scheme}://{host}:{port}/meting
         }
      }
   }
  ```

## 使用

在导入[前端插件](https://github.com/xizeyoupan/MetingJS)前，加入

```
<script>
var meting_api='http://example.com/api?server=:server&type=:type&id=:id&auth=:auth&r=:r';
</script>
```

比如

```
<script>
var meting_api='http://localhost:3000/api?server=:server&type=:type&id=:id&auth=:auth&r=:r';
</script>
```

即可。就这样吧，那我去看vtb了，88

### 相关项目

https://github.com/metowolf/MetingJS

https://github.com/metowolf/Meting-API

https://github.com/honojs/hono

https://github.com/honojs/node-server

https://github.com/camsong/fetch-jsonp

https://github.com/Binaryify/NeteaseCloudMusicApi

https://github.com/jsososo/QQMusicApi
