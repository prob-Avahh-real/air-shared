# air-shared

Shared package `@brynn/wearable-protocol` for air-* instrument apps. The repo root is the library. Do not copy sources into instrument checkouts.

Import the headless protocol from `@brynn/wearable-protocol`. Browser gesture shell: `@brynn/wearable-protocol/browser`. Microphone breath detector: `@brynn/wearable-protocol/breath`.

## 用途与 Target 判定

air-* 共享协议库，不是独立产品

- 移动端：不适用（不在本仓提交应用壳）
- 智能硬件：协议与适配器在本包内，固件不在本仓

## 目标平台

本目录不是需双 Target 交付的消费级 App。按共享库维护。

## 命令

```bash
npm run verify
```

## 助手约束

- Loop：先定可验证 Done 与停止条件；每切片过验证环；失败回灌；详见 docs/LOOP_ENGINEERING.md
- Harness：遵循根 AGENTS「Harness Engineering」；Guide=本文件，Sensor=测试/CI；同类失误二次须沉淀规则或测试（棘轮）。详见 docs/HARNESS_ENGINEERING.md
- 遵循仓库根 `AGENTS.md`：通用性/扩展性、分阶段里程碑、默认双 Target（**仅当用途适合**）
- 可选 Target 未做时可搁置；不要为不适用形态硬加 APK/穿戴
- 改动保持聚焦；公共协议留在本包，禁止静默失败
- 不要恢复手工 `cp` 同步。乐器差异写在 `protocol/air-*.json`，由 schema 与 `npm run verify` 守住
