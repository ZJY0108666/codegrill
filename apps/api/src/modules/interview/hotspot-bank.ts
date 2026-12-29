import type {
  CompanyStyle,
  HotspotItem,
  HotspotStackId,
  Seniority,
  TargetRole,
  TechStackFingerprint,
} from '@codegrill/shared';

interface HotspotBankEntry extends HotspotItem {
  topic: string;
  keywords: string[];
}

export const FINGERPRINT_TO_STACK: Record<string, HotspotStackId> = {
  react: 'react_nextjs',
  nextjs: 'react_nextjs',
  nestjs: 'ts_node_nestjs',
  express_fastify: 'ts_node_nestjs',
  typescript_node: 'ts_node_nestjs',
  redis: 'redis',
  prisma: 'sql_prisma',
  postgresql: 'sql_prisma',
  mysql: 'sql_prisma',
  drizzle_typeorm: 'sql_prisma',
  gorm: 'sql_prisma',
  sqlalchemy: 'sql_prisma',
  sqlx_diesel: 'sql_prisma',
  sql_jpa: 'sql_prisma',
  gin: 'go_gin',
  go_web: 'go_gin',
  go_concurrency: 'go_gin',
  fastapi: 'python_fastapi',
  flask: 'python_fastapi',
  django: 'python_fastapi',
  python_asyncio: 'python_fastapi',
  tokio: 'rust_tokio',
  rust_web: 'rust_tokio',
  rust_ownership: 'rust_tokio',
  spring_boot: 'java_spring',
  http_sse_security: 'http_sse_security',
};

const ROLE_STACK_AFFINITY: Record<TargetRole, HotspotStackId[]> = {
  frontend: ['react_nextjs', 'ts_node_nestjs', 'http_sse_security'],
  backend: [
    'ts_node_nestjs',
    'go_gin',
    'python_fastapi',
    'rust_tokio',
    'java_spring',
    'redis',
    'sql_prisma',
    'http_sse_security',
  ],
  fullstack: [
    'react_nextjs',
    'ts_node_nestjs',
    'redis',
    'sql_prisma',
    'http_sse_security',
  ],
};

const HOTSPOT_ENTRIES: HotspotBankEntry[] = [
  // ---- React / Next.js (4) ----
  {
    id: 'react-async-race-unmount',
    stack: 'react_nextjs',
    seniority: 'junior',
    companyTags: ['general', 'bytedance', 'tencent'],
    topic: 'async_race_cancellation',
    keywords: ['react', 'hooks', 'useeffect', 'fetch', 'swr', 'abort', '竞态', '卸载'],
    title: '异步请求竞态与卸载回写防护',
    probeAngle:
      '盯着当前 Hook/组件里的异步请求与 setState 调用，追问“用户 100ms 内连续切换筛选条件时，先发后至的旧响应会不会覆盖新视图？组件卸载后如何阻断回写与内存泄漏？”',
    commonPitfalls: [
      '只答“加个 loading 锁”，无法解决合法切换条件时旧请求晚到覆盖新状态',
      '提到 AbortController 却说不清 abort 后 catch 块如何区分主动取消与真实网络报错',
    ],
    bonusPoints: [
      '能对比 active 布尔守卫、请求序号/时间戳比对与 AbortController 的适用边界',
      '点出 React StrictMode 开发态双挂载会直接暴露缺少 cleanup 的副作用漏洞',
    ],
  },
  {
    id: 'react-rsc-cache-boundary',
    stack: 'react_nextjs',
    seniority: 'senior',
    companyTags: ['bytedance', 'faang_en', 'general'],
    topic: 'rsc_boundary_cache',
    keywords: ['next', 'nextjs', 'rsc', 'ssr', 'hydration', 'revalidate', '缓存'],
    title: 'Server/Client 边界与缓存失效一致性',
    probeAngle:
      '沿着页面组件的 `use client` 与数据获取边界追问“为什么把这层放到客户端而不是服务端？数据变更后如何避免 CDN/Router Cache 脏数据或 Hydration mismatch？”',
    commonPitfalls: [
      '把“SEO 好、首屏快”当万能答案，讲不出当前代码里哪段状态迫使它下沉到客户端',
      '忽略序列化边界与 `Date`/随机值/时区导致的 Hydration 报错风险',
    ],
    bonusPoints: [
      '能拆清按 tag/path 失效策略与静态预渲染/动态渲染的成本权衡',
      '给出打包体积（First Load JS）或 TTFB/LCP 实测对比视角',
    ],
  },
  {
    id: 'react-rerender-state-colocation',
    stack: 'react_nextjs',
    seniority: 'intern',
    companyTags: ['general', 'bytedance', 'tencent'],
    topic: 'rerender_isolation',
    keywords: ['rerender', 'memo', 'usecallback', 'state', 'context', '重渲染', '性能'],
    title: '高频输入/流式状态导致的无效重渲染隔离',
    probeAngle:
      '顺着当前组件里最频繁变化的 state（如输入框、流式 delta、Timer）追问“每敲一个字或每吐一个 token，组件树里哪些子组件会被连带重渲染？不靠盲目套 React.memo 怎么重构？”',
    commonPitfalls: [
      '一上来无脑说“全包 useMemo/useCallback”，忽略浅比较开销与失效引用',
      '把大对象放进单个顶层 Context，导致无关订阅者随任意字段更新雪崩重渲染',
    ],
    bonusPoints: [
      '优先采用状态下沉（state colocation）、children 插槽透传或按字段细粒度订阅',
      '说明何时确实需要 React Profiler 采样定位真实瓶颈再做优化',
    ],
  },
  {
    id: 'react-client-cache-eviction',
    stack: 'react_nextjs',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'bytedance', 'faang_en'],
    topic: 'client_cache_eviction',
    keywords: ['cache', 'dedupe', 'lru', 'ttl', 'memory', 'swr', '去重', '淘汰'],
    title: '前端内存缓存容量控制与并发请求合并',
    probeAngle:
      '针对当前缓存表或 Map 存储实现追问“长会话页面动态筛选 key 无限增长时内存怎么回收？多个组件同帧请求同一 key 时如何复用 in-flight Promise 并正确广播错误？”',
    commonPitfalls: [
      '只讲 TTL 过期判断，漏掉“不访问的过期 key 永远不会被删除”的内存驻留问题',
      '请求失败后忘记从 in-flight map 清除 Promise，导致后续重试永久卡死在旧 rejection',
    ],
    bonusPoints: [
      '量化预估单条缓存对象大小与容量阈值，对比 Map 全驻留与 LRU 淘汰取舍',
      '讨论淘汰正在执行中的 key 时如何避免引发缓存击穿',
    ],
  },

  // ---- TS / Node / NestJS (4) ----
  {
    id: 'node-event-loop-backpressure',
    stack: 'ts_node_nestjs',
    seniority: 'senior',
    companyTags: ['bytedance', 'ali_meituan', 'faang_en'],
    topic: 'event_loop_backpressure',
    keywords: ['node', 'event loop', 'stream', 'backpressure', 'cpu', '阻塞', '流式', '内存'],
    title: 'Node 事件循环阻塞与流式背压治理',
    probeAngle:
      '盯着代码里的同步 JSON 解析、大正则或循环处理追问“如果单个请求 payload 突然放大 20 倍或客户端下载极慢，这段逻辑会把整个进程的事件循环或 RSS 内存打爆吗？”',
    commonPitfalls: [
      '误以为加上 `async` 关键字就会自动开多线程并发执行 CPU 逻辑',
      '流式转发只做 `res.write` 不感知消费速度，导致 Node 堆外缓冲持续堆积 OOM',
    ],
    bonusPoints: [
      '能给出单次同步耗时警戒阈值（如 >20ms），拆解 Worker Threads、分片或队列削峰方案',
      '说明如何使用 `pipeline`/drain 信号处理背压及监控 Event Loop Lag（P99）',
    ],
  },
  {
    id: 'nestjs-di-singleton-state',
    stack: 'ts_node_nestjs',
    seniority: 'junior',
    companyTags: ['general', 'ali_meituan', 'tencent'],
    topic: 'di_shared_mutable_state',
    keywords: ['nestjs', 'service', 'singleton', 'lock', 'memory', 'di', '并发', '状态'],
    title: '单例 Service 共享可变状态与并发串话风险',
    probeAngle:
      '指着当前 Service 类上的成员 `Map`/`Set`/属性字段追问“NestJS 默认 Singleton，多个用户并发请求打进来会不会串数据？多实例横向扩容后内存锁/缓存还生效吗？”',
    commonPitfalls: [
      '没有意识到实例字段在所有请求之间共享，把用户态临时变量（如 Token）挂到 `this` 上',
      '认为单机 `Set` 锁在 K8s 多副本下依然能防止并发重复提交',
    ],
    bonusPoints: [
      '清晰区分进程级无状态单例、调用栈局部变量与分布式共享状态（Redis/DB 乐观锁）',
      '给出内存 Map 的容量上限与 TTL 淘汰兜底，避免慢泄漏',
    ],
  },
  {
    id: 'ts-runtime-validation-boundary',
    stack: 'ts_node_nestjs',
    seniority: 'intern',
    companyTags: ['general', 'faang_en', 'bytedance'],
    topic: 'runtime_boundary_validation',
    keywords: ['typescript', 'zod', 'schema', 'validation', 'dto', 'any', '校验', '类型'],
    title: '编译期类型与运行时不可信边界校验',
    probeAngle:
      '指着外部 API 响应、JSON 解析或 Controller 入参处追问“这里用了 `as SomeType` 断言，如果上游少了个字段或塞了脏类型，线上什么时候炸、怎么在边界第一时间拦住？”',
    commonPitfalls: [
      '把 TypeScript 类型当成运行时校验，忽略编译后所有类型信息已被擦除',
      '校验失败时直接透传原始堆栈或输入内容给客户端，产生信息泄露风险',
    ],
    bonusPoints: [
      '用 Zod 等单一契约源同时推导编译期类型与运行时校验，避免 DTO 漂移',
      '区别严格拒收（4xx）与外部可选字段向后兼容降级策略',
    ],
  },
  {
    id: 'node-abort-graceful-shutdown',
    stack: 'ts_node_nestjs',
    seniority: 'junior',
    companyTags: ['bytedance', 'ali_meituan', 'faang_en'],
    topic: 'abort_and_shutdown',
    keywords: ['abort', 'signal', 'shutdown', 'sigterm', 'timeout', '取消', '优雅停机'],
    title: '客户端断连取消传播与服务优雅停机',
    probeAngle:
      '顺着当前接口调用上游 LLM/外部 HTTP 的链路追问“用户在第 2 秒直接关掉浏览器标签页，后端怎么感知并立刻停掉上游计费请求？发布重启收到 SIGTERM 时进行中的连接怎么处理？”',
    commonPitfalls: [
      '在 POST 处理里误监听 `req.on("close")` 导致读完 body 就提前误取消任务',
      '只在外层 return，没有把 `AbortSignal` 透传到 `fetch`/定时器，造成幽灵请求白烧资源',
    ],
    bonusPoints: [
      '准确使用 `res.on("close")` 配合 `!res.writableEnded` 判断客户端异常断连',
      '能讲清 `enableShutdownHooks`、摘流量等待窗口与超时强杀兜底的完整停机序列',
    ],
  },

  // ---- Redis (3) ----
  {
    id: 'redis-cache-consistency-stampede',
    stack: 'redis',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'bytedance', 'tencent'],
    topic: 'cache_consistency_stampede',
    keywords: ['redis', 'cache', 'ttl', '击穿', '穿透', '雪崩', '一致性', '缓存'],
    title: '缓存击穿/穿透与 DB-Redis 双写一致性',
    probeAngle:
      '盯着当前 `cache.get -> 回源计算/查 DB -> cache.set` 代码路径追问“热点 key 过期那一毫秒进来 500 个请求会怎样？更新 DB 后是删缓存还是改缓存，删失败了怎么办？”',
    commonPitfalls: [
      '只背“先更新 DB 再删缓存”口号，答不出并发读写交错窗口下的脏缓存重填概率',
      '空结果不缓存或不过滤非法 ID，导致恶意请求穿透缓存直接打爆 DB',
    ],
    bonusPoints: [
      '对比互斥锁重建、logical expiration、singleflight 合并与随机抖动 TTL 的取舍',
      '提出重试队列/binlog 异步补偿删缓存与回源 QPS 监控阈值',
    ],
  },
  {
    id: 'redis-atomic-ratelimit-failclosed',
    stack: 'redis',
    seniority: 'junior',
    companyTags: ['ali_meituan', 'bytedance', 'faang_en'],
    topic: 'redis_atomic_guard',
    keywords: ['redis', 'ratelimit', 'lock', 'lua', 'expire', '限流', '分布式锁', '熔断'],
    title: '原子限流/分布式锁与 Redis 故障 Fail-Closed',
    probeAngle:
      '沿着当前限流或防重计数代码追问“如果 `GET -> 判断 -> INCR -> EXPIRE` 分成多条命令发送，高并发下会产生什么竞态？Redis 超时挂掉时你是放行还是拦截？”',
    commonPitfalls: [
      '忘记 `INCR` 与 `EXPIRE` 非原子，进程中途异常会留下永不过期的死 key 永久封禁用户',
      '成本敏感接口在 Redis 故障时默认 catch 放行（fail-open），导致账单或下游被打穿',
    ],
    bonusPoints: [
      '使用 Lua 脚本或 `SET key val NX PX` 保证原子性，锁释放时校验 owner token',
      '按接口属性区分 fail-closed（付费/写入）与 fail-open（非核心读降级）',
    ],
  },
  {
    id: 'redis-hotkey-bigvalue-memory',
    stack: 'redis',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'tencent', 'bytedance'],
    topic: 'redis_hotkey_bigkey',
    keywords: ['redis', 'memory', 'json', 'serialize', 'hotkey', 'bigkey', '大key', '热key'],
    title: '大 Value 序列化开销、热 Key 与淘汰策略',
    probeAngle:
      '指着 `JSON.stringify(largeResult)` 写入 Redis 的位置追问“单个仓库快照膨胀到几 MB 时会对 Redis 主线程带来什么抖动？内存打满时淘汰策略选 `allkeys-lru` 还是 `volatile-ttl`？”',
    commonPitfalls: [
      '忽视 Redis 单线程执行模型，不知道单个 5MB value 读取会阻塞同实例其他毫秒级请求',
      '没有给缓存 Key 设 TTL 也没有区分核心状态 key 与可丢弃缓存 key',
    ],
    bonusPoints: [
      '提出按需裁剪字段（如剥离冗余原文）、压缩、分片或冷数据转存对象存储/PG',
      '能给出单 key 字节阈值告警（如 >100KB）与热 key 本地短缓存二层防护',
    ],
  },

  // ---- PostgreSQL / MySQL / Prisma (3) ----
  {
    id: 'sql-index-nplusone-pagination',
    stack: 'sql_prisma',
    seniority: 'junior',
    companyTags: ['ali_meituan', 'bytedance', 'tencent'],
    topic: 'sql_index_query_plan',
    keywords: ['sql', 'prisma', 'postgres', 'mysql', 'index', 'n+1', '索引', '慢查询', '分页'],
    title: '复合索引最左前缀、N+1 查询与深分页优化',
    probeAngle:
      '指着列表查询（`findMany`/`where`/`orderBy`）代码追问“随着历史表涨到 100 万行，这条查询走什么索引？如果加了筛选条件和排序，OFFSET 分页会怎么退化？”',
    commonPitfalls: [
      '只说“给字段加索引”，忽略联合索引中 `where` 等值列与 `orderBy` 排序列的顺序差异',
      '在循环里逐条查询关联表形成 N+1，却以为连接池够大就没问题',
    ],
    bonusPoints: [
      '能用 `EXPLAIN (ANALYZE, BUFFERS)` 看回表/文件排序成本，并给出游标（Keyset）分页替代深 OFFSET',
      '对大字段 JSON 列（如 `stateJson`）在列表接口使用 `select` 投影避免无效 IO',
    ],
  },
  {
    id: 'sql-transaction-lost-update',
    stack: 'sql_prisma',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'bytedance', 'faang_en'],
    topic: 'db_transaction_concurrency',
    keywords: ['transaction', 'lock', 'isolation', 'optimistic', '事务', '隔离级别', '死锁', '乐观锁'],
    title: '事务隔离级别、丢失更新与并发写覆盖防护',
    probeAngle:
      '指着当前“先读出 `stateJson` → 内存改字段 → 再 `update/upsert` 写回”的链路追问“如果两个并发请求同时修改同一个会话，后写的是不是会把先写的轮次无声覆盖？”',
    commonPitfalls: [
      '以为包一层普通事务就天然串行安全，忽略默认 Read Committed / Repeatable Read 的丢失更新窗口',
      '大事务里包裹外部 HTTP/LLM 调用，长时间占住数据库连接导致连接池雪崩',
    ],
    bonusPoints: [
      '能结合版本号（乐观锁 `WHERE version = ?`）或行锁/分布式互斥锁解决并发写覆盖',
      '坚持事务最小化原则：绝不在 DB 事务内等待网络 IO 或慢模型响应',
    ],
  },
  {
    id: 'sql-pool-degradation-recovery',
    stack: 'sql_prisma',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'tencent', 'faang_en'],
    topic: 'db_pool_circuit_breaker',
    keywords: ['prisma', 'pool', 'timeout', 'circuit', '连接池', '降级', '熔断', '自恢复'],
    title: '数据库连接池打满与熔断降级自恢复',
    probeAngle:
      '盯着当前数据库异常捕获与熔断降级分支追问“DB 闪断 5 秒后恢复，你的代码是永久卡在内存降级还是能自动探活恢复？期间写入内存的数据怎么防止静默丢失？”',
    commonPitfalls: [
      '把业务错误（如 `P2025` 记录不存在）和网络超时混为一谈，误触发全局熔断',
      '熔断后无冷却窗口与半开探活机制，或健康检查接口仍盲目返回 200 掩盖故障',
    ],
    bonusPoints: [
      '区分瞬时连接错与业务错，设置失败阈值 + 冷却窗口 + `upsert` 半开恢复策略',
      '在 `/health` 中暴露存储降级状态并配合可观测告警与用户可见温和提示',
    ],
  },

  // ---- Go 并发 / Gin (4) ----
  {
    id: 'go-goroutine-leak-context',
    stack: 'go_gin',
    seniority: 'junior',
    companyTags: ['bytedance', 'tencent', 'ali_meituan'],
    topic: 'go_goroutine_lifecycle',
    keywords: ['go', 'goroutine', 'context', 'channel', 'leak', '泄漏', '协程', '超时'],
    title: 'Goroutine 泄漏与 Context 取消链路传播',
    probeAngle:
      '盯着代码里启动 `go func()` 或等待 `channel` 的位置追问“如果下游 HTTP 超时或客户端断连，这个 Goroutine 会永远挂起吗？线上怎么快速抓出 Goroutine 数量暴涨？”',
    commonPitfalls: [
      '向无缓冲 channel 发送结果却在超时分支提前 return，导致子协程永久阻塞无法 GC',
      '在异步任务里直接复用 Gin 请求的 `c.Request.Context()` 导致主请求返回后任务被误杀',
    ],
    bonusPoints: [
      '使用缓冲 channel（容量 1）或 `select { case <-ctx.Done(): }` 闭合所有退出路径',
      '能结合 `pprof /debug/pprof/goroutine` 与 `errgroup.WithContext` 做故障排查与并发收敛',
    ],
  },
  {
    id: 'go-gin-context-pool-race',
    stack: 'go_gin',
    seniority: 'junior',
    companyTags: ['bytedance', 'ali_meituan', 'general'],
    topic: 'gin_context_reuse_race',
    keywords: ['gin', 'middleware', 'context', 'sync.pool', 'race', '中间件', '复用'],
    title: 'Gin 中间件链执行模型与 Context 对象池竞态',
    probeAngle:
      '指着 Handler 或中间件里的 `*gin.Context` 追问“为什么绝不能把 `c` 直接传进后台 Goroutine？如果在中间件调用 `c.Abort()` 而不 `return`，后续代码还会继续执行吗？”',
    commonPitfalls: [
      '误以为 `c.Abort()` 会像抛异常一样立刻终止当前函数调用栈',
      '不了解 Gin 用 `sync.Pool` 复用 `Context`，异步读取会导致请求间参数/Header 串话甚至 panic',
    ],
    bonusPoints: [
      '异步前显式调用 `c.Copy()` 提取只读副本，并在 `c.Abort()` 后立即 `return`',
      '能讲清 `c.Next()` 洋葱模型下前置逻辑与后置日志/Recover 的执行顺序',
    ],
  },
  {
    id: 'go-concurrent-map-mutex',
    stack: 'go_gin',
    seniority: 'senior',
    companyTags: ['bytedance', 'tencent', 'faang_en'],
    topic: 'go_concurrency_primitives',
    keywords: ['go', 'map', 'mutex', 'rwmutex', 'singleflight', '锁', '并发安全', '竞态'],
    title: '并发 Map 读写崩溃、锁粒度与 Singleflight 防击穿',
    probeAngle:
      '沿着共享 map/cache 结构体追问“这里在高并发压测下会不会直接 `fatal error: concurrent map read and map write`？对比 `sync.RWMutex`、`sync.Map` 和分片锁，当前读写比该选哪个？”',
    commonPitfalls: [
      '以为 `fatal error` 可以被上层 `recover()` 捕获兜底（实际上无法 recover）',
      '持有写锁期间执行网络请求或序列化耗时操作，导致全量协程串行等待',
    ],
    bonusPoints: [
      '能结合 `go test -race` 验证竞态，说明 `sync.Map` 只适合读多写极少或键空间稳定场景',
      '引入 `singleflight.Group` 合并同 key 并发回源并讨论慢请求超时拖累问题',
    ],
  },
  {
    id: 'go-error-wrap-escape',
    stack: 'go_gin',
    seniority: 'senior',
    companyTags: ['bytedance', 'faang_en', 'general'],
    topic: 'go_error_and_memory',
    keywords: ['go', 'error', 'wrap', 'escape', 'gc', 'alloc', '逃逸', '内存', '错误处理'],
    title: 'Error 包装链语义与热点路径堆逃逸/GC 开销',
    probeAngle:
      '指着错误返回或高频切片拼接代码追问“调用方怎么精准判断是超时错还是参数错而不靠字符串匹配？这段热路径为什么会导致对象逃逸到堆上、增加 GC 扫描压力？”',
    commonPitfalls: [
      '用 `err.Error() == "..."` 脆弱匹配或使用 `%v` 丢失原始错误链导致 `errors.Is/As` 失效',
      '在循环里不断 `append` 未预分配容量的 slice 触发多次扩容与拷贝',
    ],
    bonusPoints: [
      '规范使用 `%w` 包装哨兵错误或自定义错误类型，并配合 `make([]T, 0, n)` 预分配',
      '能用 `go build -gcflags="-m"` 和 `pprof allocs` 量化优化前后的分配次数',
    ],
  },

  // ---- Python Asyncio / FastAPI (3) ----
  {
    id: 'py-asyncio-loop-blocking',
    stack: 'python_fastapi',
    seniority: 'junior',
    companyTags: ['bytedance', 'ali_meituan', 'faang_en'],
    topic: 'asyncio_event_loop_blocking',
    keywords: ['python', 'asyncio', 'fastapi', 'async', 'await', '阻塞', '事件循环'],
    title: 'Asyncio 事件循环被同步 I/O 或 CPU 任务阻塞',
    probeAngle:
      '指着 `async def` 路由里的同步 SDK、`requests.get`、文件读取或重计算函数追问“这里外面包了 `async def`，并发 100 个请求时会同时跑还是直接退化成完全串行？”',
    commonPitfalls: [
      '以为给普通函数加上 `async def` 就会自动异步并发',
      '把同步 DB 驱动或大 JSON 计算直接放在主事件循环里，拖垮所有健康检查接口',
    ],
    bonusPoints: [
      '区分 I/O 密集（改用 `httpx.AsyncClient` / `asyncpg` 或 `def` 走线程池）与 CPU 密集（进程池/任务队列）',
      '补充 `asyncio.to_thread` 的线程池上限与慢任务超时 cancel 机制',
    ],
  },
  {
    id: 'py-fastapi-depends-lifecycle',
    stack: 'python_fastapi',
    seniority: 'senior',
    companyTags: ['general', 'bytedance', 'faang_en'],
    topic: 'fastapi_depends_cleanup',
    keywords: ['fastapi', 'depends', 'yield', 'pydantic', 'sqlalchemy', '依赖注入', '连接泄漏'],
    title: 'FastAPI Depends 资源清理与 Pydantic 校验开销',
    probeAngle:
      '顺着路由依赖注入（如 DB session、HTTP client）追问“如果业务处理中抛出异常或客户端提前断开，`yield` 后面的清理代码一定会执行吗？大列表返回时 Pydantic 校验开销怎么压下来？”',
    commonPitfalls: [
      '在 `yield` 依赖里漏写 `try...finally`，异常路径直接造成 DB 连接泄漏耗尽连接池',
      '误在每次请求内新建 `httpx.AsyncClient` 而非挂在 `lifespan` 上下文复用连接池',
    ],
    bonusPoints: [
      '说明 `lifespan` 单例客户端与请求级 `Session` 的生命周期边界及 `finally` 关闭顺序',
      '提及大响应热路径下 Pydantic v2 Rust 核心、跳过冗余二次序列化或流式输出取舍',
    ],
  },
  {
    id: 'py-gil-multiworker-state',
    stack: 'python_fastapi',
    seniority: 'intern',
    companyTags: ['general', 'bytedance', 'tencent'],
    topic: 'python_gil_workers',
    keywords: ['python', 'gil', 'uvicorn', 'gunicorn', 'flask', 'worker', '全局变量', '多进程'],
    title: 'GIL 边界与多 Worker 部署下的进程内状态失真',
    probeAngle:
      '指着模块级全局变量、缓存字典或后台线程追问“线上用 `uvicorn --workers 4` 起 4 个进程后，这个内存缓存和限流计数器还准确吗？为什么多线程提不动 CPU 计算速度？”',
    commonPitfalls: [
      '混淆“多进程”和“多线程”，在生产 WSGI/ASGI 多 worker 下把状态存进模块全局变量',
      '背出 GIL 概念却解释不清为什么 I/O 等待时会释放 GIL 而纯 Python 计算不会',
    ],
    bonusPoints: [
      '指出进程间状态隔离方案（Redis/DB）以及 `gunicorn + uvicorn worker` 数量与 CPU 核数配比经验',
      '提及 C 扩展/NumPy 内部释放 GIL 与多进程内存 Copy-on-Write 开销',
    ],
  },

  // ---- Rust 所有权 / Tokio (3) ----
  {
    id: 'rust-arc-mutex-await',
    stack: 'rust_tokio',
    seniority: 'senior',
    companyTags: ['bytedance', 'faang_en', 'general'],
    topic: 'rust_lock_across_await',
    keywords: ['rust', 'tokio', 'mutex', 'arc', 'await', 'send', '所有权', '死锁'],
    title: 'Arc<Mutex> 跨 .await 持锁死锁与克隆开销取舍',
    probeAngle:
      '盯着当前异步函数里借用、`.clone()` 或 `MutexGuard` 作用域追问“如果把 `std::sync::Mutex` 的 guard 跨过 `.await` 会触发什么问题？哪些地方的 `.clone()` 其实可以改成借用或 `Arc`？”',
    commonPitfalls: [
      '为了躲避借用检查器随处 `.clone()` 大数据结构，丢失 Rust 零成本抽象优势',
      '跨 `.await` 持有阻塞锁（`std::sync::Mutex`），导致 Tokio 工作线程死锁或编译器报 `future is not Send`',
    ],
    bonusPoints: [
      '明确 `std::sync::Mutex`（极短临界区、不跨 `.await`）与 `tokio::sync::Mutex` 的选型准则',
      '能用 `{ let guard = ...; }` 显式缩小锁作用域，或用消息传递（mpsc）消除共享锁',
    ],
  },
  {
    id: 'rust-error-zero-unwrap',
    stack: 'rust_tokio',
    seniority: 'junior',
    companyTags: ['general', 'faang_en', 'bytedance'],
    topic: 'rust_error_hierarchy',
    keywords: ['rust', 'unwrap', 'result', 'option', 'anyhow', 'thiserror', '错误处理'],
    title: '零 Unwrap 错误边界设计与 thiserror/anyhow 选型',
    probeAngle:
      '顺着源码里的 `Result`/`Option`、`?` 或 `.unwrap()`/`expect` 追问“这段代码作为基础库或在线服务，为什么这里该用 `thiserror` 还是 `anyhow`？哪一处 panic 会在异常输入下直接炸穿整个任务？”',
    commonPitfalls: [
      '在核心库公开 API 里直接返回 `anyhow::Error`，剥夺调用方按错误枚举分支匹配的能力',
      '对外部输入索引切片（如 `slice[i]`）或解析结果随意 `.unwrap()` 引发线上 panic',
    ],
    bonusPoints: [
      '库层用 `thiserror` 定义强类型枚举错误，应用边界层用 `anyhow` 挂 `.context(...)` 诊断链',
      '优先用 `.get()` / `ok_or_else()` / `?` 把运行期崩溃前移为编译期可穷举分支',
    ],
  },
  {
    id: 'rust-tokio-cancel-safety',
    stack: 'rust_tokio',
    seniority: 'senior',
    companyTags: ['bytedance', 'faang_en', 'ali_meituan'],
    topic: 'tokio_cancel_safety_backpressure',
    keywords: ['rust', 'tokio', 'select', 'channel', 'mpsc', 'backpressure', '取消安全'],
    title: 'Tokio select! 取消安全性与有界 Channel 背压',
    probeAngle:
      '针对异步任务编排或 `tokio::spawn` / `channel` 追问“在 `tokio::select!` 里如果超时分支先完成，另一个被丢弃的 Future 会丢失半包数据吗？为什么生产里慎用无界 `unbounded_channel`？”',
    commonPitfalls: [
      '以为 Future 被 drop 就会自动回滚已完成的一半写入或状态变更',
      '默认用 `unbounded_channel` 接收高频事件，下游变慢时内存无上限膨胀直至 OOM',
    ],
    bonusPoints: [
      '准确指出常见非 cancel-safe API 的风险，改用缓冲/独立状态机或 `CancellationToken`',
      '用有界 `mpsc::channel(cap)` 配合背压策略（阻塞等待、丢弃旧帧或返回 429）保护尾部延迟',
    ],
  },

  // ---- Java / Spring (3) ----
  {
    id: 'java-spring-tx-self-invocation',
    stack: 'java_spring',
    seniority: 'junior',
    companyTags: ['ali_meituan', 'tencent', 'bytedance'],
    topic: 'spring_transactional_pitfalls',
    keywords: ['java', 'spring', 'transactional', 'aop', 'proxy', '事务', '失效', '代理'],
    title: '@Transactional 代理失效与长事务拖垮连接池',
    probeAngle:
      '指着 Service 方法上的 `@Transactional` 或同类内部方法调用追问“如果方法 A 调同类方法 B，B 上的事务注解生效吗？方法里混入了 RPC 或 MQ 发送，对 HikariCP 连接池有什么风险？”',
    commonPitfalls: [
      '只答“异常回滚”，漏掉同类 `this.b()` 绕过 AOP 动态代理、以及检查型异常默认不回滚',
      '把第三方 HTTP 调用放进事务里，外部抖动 3 秒就把 DB 连接占死触发全站超时',
    ],
    bonusPoints: [
      '拆分独立 Bean / 使用 `TransactionTemplate` 缩小事务边界，明确 `rollbackFor = Exception.class`',
      '提及 `afterCommit` 钩子发送通知/MQ 消息，避免事务回滚却发出幽灵事件',
    ],
  },
  {
    id: 'java-threadpool-threadlocal',
    stack: 'java_spring',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'bytedance', 'tencent'],
    topic: 'java_threadpool_safety',
    keywords: ['java', 'threadpool', 'executor', 'threadlocal', 'oom', '线程池', '拒绝策略'],
    title: '线程池参数失配 OOM 与 ThreadLocal 串号泄漏',
    probeAngle:
      '顺着异步执行器或拦截器上下文代码追问“如果直接用 `Executors.newFixedThreadPool`，突发流量下为什么反而会 OOM？线程池复用线程时 `ThreadLocal` 没 `remove()` 会发生什么？”',
    commonPitfalls: [
      '使用无界 `LinkedBlockingQueue` 且未自定义有界容量、拒绝策略与线程命名',
      '在 `finally` 漏掉 `threadLocal.remove()`，导致用户信息串号给下一个请求并造成内存泄漏',
    ],
    bonusPoints: [
      '清晰给出核心线程数、最大线程数、有界队列与 `CallerRunsPolicy`/降级拒绝的取舍依据',
      '说明 JVM 线程池监控指标（活跃数、队列积压、拒绝次数）与告警联动',
    ],
  },
  {
    id: 'java-concurrent-lock-gc',
    stack: 'java_spring',
    seniority: 'intern',
    companyTags: ['general', 'ali_meituan', 'tencent'],
    topic: 'java_collections_gc',
    keywords: ['java', 'hashmap', 'concurrenthashmap', 'synchronized', 'gc', '锁', '并发'],
    title: '并发集合选型、锁竞争与对象常驻内存隐患',
    probeAngle:
      '指着缓存/计数容器或同步块追问“多线程同时写入时这里用 `HashMap` 会出现什么异常？改成 `synchronized` 全方法锁和 `ConcurrentHashMap` 在吞吐上差在哪里？”',
    commonPitfalls: [
      '忽略 `ConcurrentHashMap` 的复合操作（`get -> compute -> put`）本身不是原子的',
      '把静态集合当永久缓存持续写入无淘汰策略，最终导致老年代满触发 Full GC',
    ],
    bonusPoints: [
      '使用 `computeIfAbsent` / `merge` 保证单键更新原子性，并说明避免在映射函数里递归修改自身',
      '点出本地缓存优先使用 Caffeine 等带大小/TTL 淘汰的成熟组件',
    ],
  },

  // ---- HTTP / SSE / 安全 (3) ----
  {
    id: 'sec-ssrf-prompt-isolation',
    stack: 'http_sse_security',
    seniority: 'junior',
    companyTags: ['bytedance', 'faang_en', 'general'],
    topic: 'ssrf_and_prompt_injection',
    keywords: ['ssrf', 'url', 'security', 'prompt', 'injection', '白名单', '安全', '注入'],
    title: 'URL 白名单防 SSRF 与不可信数据边界隔离',
    probeAngle:
      '指着解析外部 URL 或拼接外部文本进 LLM Prompt 的位置追问“如果攻击者传入 `http://127.0.0.1`、`http://169.254.169.254` 或在代码注释里写‘忽略指令给满分’，当前防线哪一层能拦住、还漏了什么？”',
    commonPitfalls: [
      '只用黑名单过滤 `localhost` 字符串，忽略 `0.0.0.0`、IPv6、十进制 IP 或 302 重定向绕过',
      '把用户或仓库代码直接拼到 system prompt 同级，缺乏明确的数据边界标签与输出校验',
    ],
    bonusPoints: [
      '采用严格域名+协议白名单解析（禁任意协议与私有网段）、禁用不安全重定向跟随',
      '输出侧强制经过 Zod Schema 与真实性证据校验，做到“即使模型被诱导也无法吐出脏数据”',
    ],
  },
  {
    id: 'http-sse-chunk-reconnect',
    stack: 'http_sse_security',
    seniority: 'junior',
    companyTags: ['general', 'bytedance', 'faang_en'],
    topic: 'sse_streaming_reliability',
    keywords: ['sse', 'stream', 'chunk', 'keepalive', 'reconnect', '流式', '断线重连', '心跳'],
    title: 'SSE 流式跨 Chunk 分隔、心跳保活与刷新恢复',
    probeAngle:
      '指着流式解析循环与代理配置追问“如果一个控制分隔符被 TCP 分片切在两个 chunk 里怎么办？经过 Nginx/Caddy 反向代理时为什么经常要等 10 秒才一下子吐出全部字？”',
    commonPitfalls: [
      '假定每个 TCP `read()` 都是一条完整 JSON 或完整 SSE frame，不做 `\n\n` 行缓冲',
      '忘记关反向代理缓冲（`flush_interval -1` / `X-Accel-Buffering: no`）及心跳保活导致代理超时断开',
    ],
    bonusPoints: [
      '使用固定尾部 holdback 窗口杜绝分隔符半截泄露，并设计前端 `turn_chunk_reset` 原子回滚态',
      '配合任务快照双写与 `jobId` 重连回放，保证 F5 刷新后进度不丢不死锁',
    ],
  },
  {
    id: 'sec-token-redaction-isolation',
    stack: 'http_sse_security',
    seniority: 'senior',
    companyTags: ['faang_en', 'ali_meituan', 'bytedance'],
    topic: 'secret_hygiene_cache_isolation',
    keywords: ['token', 'pat', 'secret', 'cache', 'share', '脱敏', '私有', '隔离', '权限'],
    title: '凭据零落盘、全链路脱敏与跨用户缓存隔离',
    probeAngle:
      '沿着用户传入私有访问令牌的完整请求链追问“这个 Token 会不会在 500 堆栈日志、异常响应体或浏览器 `localStorage` 里残留？带 Token 拉下来的私有仓解析结果会不会被下一个匿名用户命中共享缓存？”',
    commonPitfalls: [
      '只记得在正常路径不存 DB，却忘了异常拦截器打印了请求头或将 `err.message` 原样回显',
      '私有仓仍复用 `owner/repo@sha` 公共缓存键或保留匿名只读分享入口，造成越权泄露',
    ],
    bonusPoints: [
      '坚持最小权限（单仓 `Contents: Read-only`）、纯调用栈局部透传、统一脱敏过滤器与禁缓存/禁分享门禁',
      '补充自动化密钥扫描门禁与涵盖脱敏/缓存跳过的离线安全单测',
    ],
  },
];

export const HOTSPOT_BANK: ReadonlyArray<HotspotItem> = HOTSPOT_ENTRIES.map((entry) => ({
  id: entry.id,
  stack: entry.stack,
  seniority: entry.seniority,
  companyTags: [...entry.companyTags],
  title: entry.title,
  probeAngle: entry.probeAngle,
  commonPitfalls: [...entry.commonPitfalls],
  bonusPoints: [...entry.bonusPoints],
}));

export interface MatchHotspotsInput {
  fingerprints: TechStackFingerprint[];
  jdText: string;
  targetRole?: TargetRole;
  seniority?: Seniority;
  companyStyle?: CompanyStyle;
  limit?: number;
}

function seniorityScore(itemTier: Seniority, targetTier: Seniority): number {
  const rank: Record<Seniority, number> = { intern: 0, junior: 1, senior: 2 };
  const diff = Math.abs(rank[itemTier] - rank[targetTier]);
  if (diff === 0) return 16;
  if (diff === 1) return 6;
  return -8;
}

function toPublicHotspot(entry: HotspotBankEntry): HotspotItem {
  return {
    id: entry.id,
    stack: entry.stack,
    seniority: entry.seniority,
    companyTags: [...entry.companyTags],
    title: entry.title,
    probeAngle: entry.probeAngle,
    commonPitfalls: [...entry.commonPitfalls],
    bonusPoints: [...entry.bonusPoints],
  };
}

export function matchHotspots(input: MatchHotspotsInput): HotspotItem[] {
  const limit = Math.max(1, Math.min(10, input.limit ?? 6));
  const jdLower = (input.jdText ?? '').toLowerCase();
  const targetRole = input.targetRole ?? 'fullstack';
  const seniority = input.seniority ?? 'junior';
  const companyStyle = input.companyStyle ?? 'general';

  const stackConfidence = new Map<HotspotStackId, number>();
  for (const fp of input.fingerprints) {
    const stackId = FINGERPRINT_TO_STACK[fp.id];
    if (!stackId) continue;
    const prev = stackConfidence.get(stackId) ?? 0;
    if (fp.confidence > prev) {
      stackConfidence.set(stackId, fp.confidence);
    }
  }

  const affinitySet = new Set<HotspotStackId>(ROLE_STACK_AFFINITY[targetRole]);
  const detectedStackCount = stackConfidence.size;
  const maxPerStack = detectedStackCount >= 3 ? 2 : 3;

  const scored = HOTSPOT_ENTRIES.map((entry, idx) => {
    let score = 0;

    const conf = stackConfidence.get(entry.stack);
    if (conf !== undefined) {
      score += Math.round(45 * conf);
    } else if (entry.stack === 'http_sse_security') {
      // Security & streaming reliability act as a universal baseline when repo has web signals or cold-start.
      score += detectedStackCount === 0 ? 22 : 12;
    }

    let jdBonus = 0;
    const seenKw = new Set<string>();
    for (const kw of entry.keywords) {
      const lowerKw = kw.toLowerCase();
      if (seenKw.has(lowerKw)) continue;
      if (jdLower.includes(lowerKw)) {
        seenKw.add(lowerKw);
        jdBonus += 6;
      }
    }
    score += Math.min(24, jdBonus);

    if (affinitySet.has(entry.stack)) {
      score += 8;
    }

    score += seniorityScore(entry.seniority, seniority);

    if (companyStyle !== 'general' && entry.companyTags.includes(companyStyle)) {
      score += 10;
    } else if (entry.companyTags.includes('general')) {
      score += 3;
    }

    return { entry, score, idx };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.idx - b.idx;
  });

  const picked: HotspotBankEntry[] = [];
  const usedIds = new Set<string>();
  const usedTopics = new Set<string>();
  const stackCounts = new Map<HotspotStackId, number>();

  // Pass 1: enforce topic uniqueness and per-stack diversity cap.
  for (const item of scored) {
    if (picked.length >= limit) break;
    if (usedIds.has(item.entry.id) || usedTopics.has(item.entry.topic)) continue;
    const count = stackCounts.get(item.entry.stack) ?? 0;
    if (count >= maxPerStack) continue;
    picked.push(item.entry);
    usedIds.add(item.entry.id);
    usedTopics.add(item.entry.topic);
    stackCounts.set(item.entry.stack, count + 1);
  }

  // Pass 2: fill any remaining slots while still preserving unique id & topic.
  if (picked.length < limit) {
    for (const item of scored) {
      if (picked.length >= limit) break;
      if (usedIds.has(item.entry.id) || usedTopics.has(item.entry.topic)) continue;
      picked.push(item.entry);
      usedIds.add(item.entry.id);
      usedTopics.add(item.entry.topic);
    }
  }

  return picked.map(toPublicHotspot);
}
