## L-001 · Do and Don't are the same
**Source:** a/b#1
**Why:** a copy-paste slip that would teach nothing.

**Don't**
```ts
await expect(page.getByTestId('balance')).toBeVisible()
```

**Do**
```ts
await expect(page.getByTestId('balance')).toBeVisible()
```
