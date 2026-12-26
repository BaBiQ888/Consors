# GNU Make 3.81+ (including macOS). The same file ships in all four archives.
.DEFAULT_GOAL := help
.NOTPARALLEL:

# Standalone archives carry only the entry points they can run.
web := $(wildcard frontend/start.mjs)
api := $(wildcard backend/dist/start.js backend/src/start.ts)
full := $(wildcard scripts/develop.mjs)
source := $(wildcard scripts/test-module.mjs)
checks := check-harness check-delivery check-market check-aftercare check-workflow check-agents check-collaboration

ifneq ($(word 2,$(filter test pg-test monitor-soak $(checks),$(MAKECMDGOALS))),)
$(error 每次只运行一个模块的测试或验收，请分开执行)
endif

ifneq ($(wildcard scripts/evaluate.mjs),)
.PHONY: evaluate
evaluate:
	node scripts/evaluate.mjs
endif

.PHONY: help
help:
	@printf '%s\n' 'Consors · Node.js 22.13+ · 在当前目录运行 make <目标>'
ifneq ($(full),)
	@printf '%s\n' '  dev         双进程启动网页和 API（默认 4399 / 4398）' \
		'  start       单进程本机服务' '  tools       本机服务并启用工具' \
		'  cloud       独立同步站（默认 4400）'
endif
ifneq ($(api),)
	@printf '%s\n' '  backend     仅启动 API' '  distribution  启动只读桌面分发服务（需先配置环境）'
ifneq ($(wildcard scripts/macos-api.mjs),)
	@printf '%s\n' '  api-up      macOS 当前登录期间常驻 API，可指定 API_DIR=原工作目录' \
		'  api-status  检查常驻 API 进程和本机接口' \
		'  api-restart 重启常驻 API，保留网页和数据' \
		'  api-down    停止常驻 API，保留数据'
endif
ifneq ($(wildcard scripts/migrate-storage.mjs),)
	@printf '%s\n' '  migrate-db  导入停服备份，指定 MODE=office 或 hosted 和 BACKUP=目录'
endif
endif
ifneq ($(wildcard scripts/evaluate.mjs),)
	@printf '%s\n' '  evaluate    查看评测配置和场景，不发送模型请求'
endif
ifneq ($(web),)
	@printf '%s\n' '  frontend    仅启动网页，需先启动 API'
endif
ifneq ($(full),)
	@printf '%s\n' '专项验收 · 每次选择一项' \
		'  check-harness        员工' '  check-delivery       项目' \
		'  check-market         市集' '  check-aftercare      售后' \
		'  check-workflow       开放日' '  check-agents         智能体' \
		'  check-collaboration  协作'
endif
ifneq ($(source),)
	@printf '%s\n' '本机 Docker 开发库 · 独立数据目录' \
		'  dev-pg      启动 PostgreSQL、网页和 API（4499 / 4498）' \
		'  pg-up       仅启动 PostgreSQL（127.0.0.1:55432）' \
		'  pg-shell    进入开发库 psql' '  pg-test     单独运行存储模块的 PG 用例' \
		'  pg-stop     停止开发库并保留卷'
	@printf '%s\n' '源码维护 · 首次使用先执行 npm ci 和 make build' \
		'  build       构建网页、后端及验收产物' '  check       静态检查和设计校验' \
		'  test        单模块回归，如 make test FILE=tests/split.test.mjs PATTERN=端口冲突' \
		'  monitor-soak  隔离短测并演示运行告警' \
		'  check-package  检查发布输入' '  pack        构建并生成本地压缩包'
endif

ifneq ($(web),)
.PHONY: frontend
frontend:
	node frontend/start.mjs
endif

ifneq ($(api),)
ifneq ($(wildcard scripts/migrate-storage.mjs),)
.PHONY: migrate-db
migrate-db: export MODE := $(value MODE)
migrate-db: export BACKUP := $(value BACKUP)
migrate-db:
	node scripts/migrate-storage.mjs "$$MODE" "$$BACKUP"
endif
.PHONY: backend distribution
distribution:
	node backend/dist/bootstrap/distribution.js serve
backend:
	node backend/dist/start.js --api-only
ifneq ($(wildcard scripts/macos-api.mjs),)
api_jobs := api-up api-status api-restart api-down
.PHONY: $(api_jobs)
ifneq ($(filter $(api_jobs),$(MAKECMDGOALS)),)
override API_DIR := $(value API_DIR)
override CONSORS_API_PORT := $(value CONSORS_API_PORT)
override REPLACE_PID := $(if $(filter command line,$(origin REPLACE_PID)),$(value REPLACE_PID))
export API_DIR CONSORS_API_PORT REPLACE_PID
endif
$(api_jobs):
	node scripts/macos-api.mjs $(@:api-%=%)
endif
endif

ifneq ($(full),)
.PHONY: dev start tools cloud $(checks)
dev:
	node scripts/develop.mjs
start:
	node backend/dist/start.js --open
tools:
	node backend/dist/start.js --tools --open
cloud:
	node backend/dist/start.js --cloud --open
$(checks):
	node scripts/$@.mjs
endif

ifneq ($(source),)
.PHONY: dev-pg pg-up pg-shell pg-test pg-stop
dev-pg pg-up pg-shell pg-test pg-stop:
	sh deploy/dev-postgres.sh $@

.PHONY: build check test check-package pack monitor-soak
monitor-soak:
	node scripts/monitor-soak.mjs --seconds=2 --interval-ms=250 --inject
build check:
	npm run $@
check-package:
	npm run check:package
pack:
	npm run pack:local

# Pass literal values through the environment. Do not evaluate regexes as
# make expressions or interpolate user input into the shell command.
override FILE := $(value FILE)
override PATTERN := $(value PATTERN)
export FILE PATTERN
test:
	@node scripts/test-module.mjs "$$FILE" $${PATTERN:+"$$PATTERN"}
endif
