"""Real, pinned upstream changes. Only the parent tree and one named exception
scaffold go to participants. No solutions, future tests or git history."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Project:
    slug: str
    fix: str
    package: str
    targets: str
    ticket: str
    scaffold: str = ""

    @property
    def repo(self):
        return self.slug.split("/")[1]

    @property
    def django(self):
        return self.package == "django"

    @property
    def test_files(self):
        return [f"tests/{s}.py" for s in self.targets.split()] if not self.django else [
            f"tests/{s.replace('.', '/')}/tests.py" if "." not in s else f"tests/{s.replace('.', '/')}.py"
            for s in self.targets.split()
        ]


PROJECTS = {
    "F": Project("pallets/flask", "daf1510a4bda652ac2cfca03ec5567b03ddf8bf1", "src/flask",
                 "test_templating test_blueprints",
                 "模板注册装饰器现在不能省略括号。请让应用和蓝图的各类 Jinja 模板注册装饰器都支持直接装饰函数，"
                 "同时保留空括号、显式命名（位置参数或 name 关键字）、原函数身份和延迟注册语义。"),
    "C": Project("pallets/click", "d946074a8fd4bd743dcde12e08e1561f062a2a68", "src/click",
                 "test_formatting test_commands",
                 "带 ANSI 样式的帮助文本会提前换行，甚至把控制序列切断。请修复 Click 的换行及实际帮助输出，"
                 "让正文、长词、首行和后续缩进的宽度按可见字符计算，去掉 ANSI 后布局与同样的纯文本一致。保留样式和原有纯文本行为。"),
    "J": Project("pallets/jinja", "1655128cfc0e8b598d5b3f361a3983f82098276b", "src/jinja2",
                 "test_async test_async_filters test_inheritance",
                 "异步渲染提前结束时，Trio 会报告异步生成器没有被及时关闭。请排查整个渲染和过滤链路，"
                 "保证显式关闭或异常退出能够释放所拥有的内层流，包含嵌套和继承场景。保留同步行为，"
                 "兼容 asyncio、Trio 以及没有 aclose 的普通迭代器，不能屏蔽警告。"),
    "D": Project("django/django", "9e06baf2e4dd17834b5deaf3a3e6ae3bff2fcf26", "django",
                 "httpwrappers pagination test_client utils_tests.test_text",
                 "Django 的异步包装层在外层提前关闭后仍会持有内层迭代器。请修复流式响应及相关消费路径，"
                 "包括分页、测试客户端和压缩。显式关闭后内层 finally 应立即执行，调用方传入的没有 aclose 的迭代器也要正常。"
                 "保留同步行为，检查其他同类路径。"),
    "M": Project("Python-Markdown/markdown", "b97b56cb3d65b46eb976ef69c8718fc8de431b69", "markdown",
                 "test_syntax/extensions/test_attr_list test_syntax/extensions/test_fenced_code",
                 "attr_list 会把 download 等无值属性错误改成同名字符串。请在解析、处理和 HTML/XHTML 输出中区分无值与显式同名值。"
                 "无值属性解析为 None，普通属性原样输出裸名，按两种格式各自的布尔属性规则保留历史行为。"
                 "序列化器也要支持直接传入的 None，围栏代码配置中的无值开关保持原语义。"),
    "A": Project("python-attrs/attrs", "4b5b295bb815bf845fa3570bf63781a88212db40", "src/attr",
                 "test_setattr",
                 "让 on_setattr 支持生成器函数钩子，覆盖传统和现代入口以及类级、字段级声明。第一次 yield 的值写入属性，"
                 "再继续执行；写入前失败不改原值，写入后失败保留新值并传播异常。多次 yield 要关闭生成器并抛出 "
                 "RuntimeError，消息含 Generator on_setattr hook yielded more than once。保留初始化、普通钩子及 NO_OP 语义。"),
    "S": Project("tobymao/sqlglot", "3ac233c54cb8db46480f4778b4c7b6fcaab43d40", "sqlglot",
                 "dialects/test_trino dialects/test_presto",
                 "给 Presto/Trino 的 FORMAT_DATETIME 补齐 Joda 时间格式的解析、同方言往返和 BigQuery 转译。"
                 "使用现有时间表达式和目标方言习惯，支持标准的年、月、日、星期、年内日、12/24 小时、分秒、AM/PM 和 ss.SSS 毫秒。"
                 "无法无损映射的格式（空串、动态、引号、百分号、时区、非标准长度、单 d 或独立的 SSS）保留原函数。"
                 "不要影响 DATE_FORMAT 及原生 BigQuery 格式。"),
    "W": Project("pallets/werkzeug", "9bca0b8eab3bdca5cd67a9a736988ac94eb7fa4f", "src/werkzeug",
                 "test_routing",
                 "路由表接受了重复规则。请在加入 Map 时识别重复并抛出已有的 DuplicateRuleError(existing, duplicate)。"
                 "按编译后的路径结构、启用的域匹配方式和 WebSocket 模式判断；只改变量名仍算重复，不同转换器须能并存。"
                 "只实现这版契约，不额外按 endpoint 或 methods 区分。保留异常中两个规则的身份。",
                 "src/werkzeug/routing/exceptions.py"),
}

DEV = "FCJ"
HOLD = "DMASW"
TEST = "tests/test_impact.py"

# Revert a real file or method, or introduce a single local behavior change.
# Preflight requires each variant to preserve the selected parent tests but
# fail one or more independently supplied upstream tests.
EDGES = {
    "F": {f"{scope}.{kind}": (f"sansio/{module}.py", prefix + "template_" + kind)
          for scope, module, prefix in (("app", "app", ""), ("blueprint", "blueprints", "app_"))
          for kind in ("filter", "test", "global")},
    "C": {
        "indent": ("_textwrap.py", "self.width - term_len(indent)", "self.width - len(indent)"),
        "word": ("_textwrap.py", "n = term_len(chunks[-1])", 'n = term_len(chunks[-1]) - int(chr(27) in chunks[-1])'),
        "cut": ("_textwrap.py", "cut = _truncate_visible(last, space_left)", "cut = last[:space_left]"),
    },
    "J": {
        "outer": ("environment.py",),
        "iteration": ("async_utils.py",),
        "include": ("compiler.py", "visit_Include"),
        "inheritance": ("compiler.py", "visit_Template"),
        "block": ("compiler.py", "CodeGenerator.visit_Block"),
    },
    "D": {
        "stream": ("http/response.py",),
        "paging": ("core/paginator.py",),
        "client": ("test/client.py",),
        "compression": ("utils/text.py",),
    },
    "M": {
        "parse": ("extensions/attr_list.py", "return t, None", "return t, t"),
        "explicit": ("serializers.py", " and k in BOOLEAN_ATTRIBUTES['html']", ""),
        "booleans": ("extensions/attr_list.py", "if name.lower() in BOOLEAN_ATTRIBUTES.get", "if False and name.lower() in BOOLEAN_ATTRIBUTES.get"),
        "unescape": ("treeprocessors.py",),
        "fence": ("extensions/fenced_code.py",),
    },
    "A": {
        "assign": ("_make.py", "nval = next(gen)", "next(gen)\n                nval = val"),
        "class": ("_make.py", "if is_gen():", "if is_gen() and a.on_setattr is not None:"),
        "after": ("_make.py", "except StopIteration:\n                    return\n\n                gen.close()",
                  "except (StopIteration, RuntimeError):\n                    return\n\n                gen.close()"),
        "twice": ("_make.py", "gen.close()\n                msg =", "gen.close()\n                return\n                msg ="),
    },
    "S": {
        "parse": ("parsers/presto.py",),
        "roundtrip": ("generators/presto.py",),
        "precision": ("dialects/bigquery.py",),
        "calendar": ("dialects/presto.py", '        "DDD": "%j",', ''),
    },
    "W": {
        "static": ("routing/matcher.py", "if rule == existing:", 'if "<" in rule.rule and rule == existing:'),
        "dynamic": ("routing/matcher.py", "if rule == existing:", 'if "<" not in rule.rule and rule == existing:'),
        "domain": ("routing/matcher.py", "if rule == existing:", "if rule == existing and rule.subdomain == existing.subdomain:"),
    },
}
