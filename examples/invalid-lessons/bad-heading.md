## Use web-first assertions
**Source:** a/b#1
**Why:** no id, so the lesson cannot be referenced from a review.

**Don't**
```ts
await page.waitForTimeout(3000)
```

**Do**
```ts
await expect(page.getByTestId('balance')).toBeVisible()
```
