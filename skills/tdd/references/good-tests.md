# Good tests

## The test

Name one observable behavior (`rejects an empty email`). Exercise real code through a public interface. The test should survive internal rewrites. Name a production change that would break it or rethink the test.

Heavy setup or pervasive mocks suggest tight coupling. Try a simpler public seam. If testing requires production state, brittle mocks or disproportionate infrastructure, use a repeatable command, script or browser check.

## Anti-patterns

**Implementation coupling**. Avoid private methods, internal call counts or ordering and side channels. Read results through the public interface.

```ts
// BAD: verifies through the database instead of the interface
await createUser({ name: "Alice" });
expect(await db.query("SELECT * FROM users WHERE name = ?", ["Alice"])).toBeDefined();

// GOOD: verifies through the interface
const user = await createUser({ name: "Alice" });
expect((await getUser(user.id)).name).toBe("Alice");
```

**Tautology**. Use a literal or worked example independent of the implementation.

```ts
// BAD
const expected = items.reduce((s, i) => s + i.price, 0);
expect(calculateTotal(items)).toBe(expected);

// GOOD
expect(calculateTotal([{ price: 10 }, { price: 5 }])).toBe(15);
```

**Testing the mock**. Check the real outcome even when simulating failure.

```ts
// BAD
const op = jest.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce("ok");
await retry(op);
expect(op).toHaveBeenCalledTimes(2);

// GOOD
let attempts = 0;
const op = async () => { if (++attempts < 2) throw new Error("fail"); return "ok"; };
expect(await retry(op)).toBe("ok");
expect(attempts).toBe(2);
```

Choose test organization around the public contract. Shared fixtures and table-driven cases are useful when each failure remains identifiable.

## Mocking

Use the project's isolation strategy. Verify real integration when that boundary carries the risk. Keep doubles consistent with recorded responses or contract tests.

## Coverage

Choose success, failure and boundary cases based on the risks. Check observable consequences including side effects.

For each risky rule, name a plausible defect the test must catch and a different valid implementation it must accept. If two outcomes are allowed, assert the shared guarantee. Preserve exact checks wherever the contract fixes the result.
