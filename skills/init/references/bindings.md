# Keep project API choices replaceable

Use this with [design mode](design.md) when the final names, package layout or calls are still open. Put the behavior the user needs in the assertion. Isolate any assumed API in a small test helper. Keep a second implementation with different calls in mind. Keep unconfirmed business fields and extra guarantees out of blocking assertions.

For shared calls, the optional top-level `testApi` field is a string containing native source. It can also be useful for a single behavior when the interface is undecided. It requires a generated `code` check. It belongs to this project and lives alongside the checks. Use it for imports, construction and direct method or result mapping. Avoid branching on test values, reimplementing behavior or supplying outcomes the project cannot report. Treat any code change as reviewable.

| Stack | How a check uses the shared helper |
|---|---|
| Go | Supply `package main`, imports and helper functions. The generated command compiles project_api.go with each check. Call the helpers directly without importing the proposed project in every test. |
| Python | Import the functions from `project_api` in the generated test. The runner places project_api.py beside it. Use the intended local package in the helper. |
| JavaScript, TypeScript | Export JavaScript functions in the helper. Import them from `./project_api.mjs`. Relative imports in the helper start in .gmstack/contracts. |

For example, a tool should preserve the sign on every conversion. Both a module function and an instance method can satisfy the same assertion.

~~~json
{
  "tier":"S","stack":"python","source":"src/units",
  "requirements":{"sign":"Converting values preserves their sign."},
  "testApi":"from units import convert as scale",
  "decisions":[{
    "name":"sign","covers":["sign"],"why":"A conversion must keep credits and debits separate.",
    "custom":{"type":"check","allow":"A negative number stays negative.","reject":"The result is always an absolute value.",
      "code":"from project_api import scale\n\ndef check(expect):\n    expect(scale(-8) < 0, 'lost negative sign')\n    expect(scale(8) > 0, 'lost positive sign')"}
  }]
}
~~~

If the API changes, `testApi` can instead import the class and call its method. Re-run the same checks with the original assertions. If no mapping preserves their meaning, flag the mismatch and revisit that decision.

For Go, add `--gofmt` to `--design` for preview, `--out` and `--check` in a trusted toolchain. This explicitly runs gofmt on submitted Go source via standard input. It never runs that source. Use the same Go version on each run. The default preview requires only Node. Validate generated code in a disposable environment before adoption.
