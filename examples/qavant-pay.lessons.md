# Lessons – Qavant Pay

Do/Don't pairs from real reviews. Each one is a mistake that was made once, with the code that fixed it.
Add a lesson whenever a PR with the label `ai-lesson` corrects something the next test could repeat.

## L-001 · A double-submit test must click twice within one JS task
**Source:** peterolah-qa/qavant-pay#50 (journal 2.4)
**Why:** React re-renders the disabled button between two separate Playwright clicks, so the guard is never exercised. The test passed even with the guard removed.

**Don't**
```ts
// passes without the guard: the button is already disabled when the second click arrives
await transfer.sendButton.dblclick()
expect(bank.transferRequests).toHaveLength(1)
```

**Do**
```ts
// a real double tap on a slow phone: both clicks land before React re-renders
await transfer.sendButton.evaluate((button: HTMLButtonElement) => {
  button.click()
  button.click()
})
expect(bank.transferRequests).toHaveLength(1)
```

## L-002 · Never freeze time at a fixed date when the database keeps its own clock
**Source:** peterolah-qa/qavant-pay#49 (journal 2.1)
**Why:** sandboxes were stored with the frozen JavaScript date, while the cleanup query used Postgres `now()`. One day later the test deleted its own sandbox and failed with no code change.

**Don't**
```ts
vi.useFakeTimers()
vi.setSystemTime(new Date('2026-10-03T10:00:00Z'))
```

**Do**
```ts
// fake only Date, starting from the real now; move it with relative jumps
vi.useFakeTimers({ toFake: ['Date'] })
vi.advanceTimersByTime(29_999)
```

## L-003 · Inject the fault the user can actually meet: booked, but the response is lost
**Source:** peterolah-qa/qavant-pay#50 (journal 2.5)
**Why:** aborting the request before the bank books it proves nothing about double booking. The risky case is a transfer that was booked and whose response never reached the phone.

**Don't**
```ts
// the bank never saw the request, so a retry cannot book twice anyway
await page.route('**/api/transfers', (route) => route.abort())
```

**Do**
```ts
const bank = await mockBank(page, {
  loggedIn: true,
  onTransfer: (_request, attempt) => (attempt === 1 ? 'lost-response' : undefined),
})
// …send, see "Trying again is safe", retry
expect(bank.transferRequests[1].idempotencyKey).toBe(bank.transferRequests[0].idempotencyKey)
```

## L-004 · Prepare state with the mocked bank, test only the feature through the UI
**Source:** peterolah-qa/qavant-pay#50 (journal 2.6)
**Why:** logging in through the PIN screen in every transfer test makes it slower and lets a PIN bug fail twenty unrelated tests. The mocked bank uses the real domain code, so it cannot drift from the server.

**Don't**
```ts
await mockBank(page)
await pin.open()
await pin.enter('1234') // login is not what this test is about
await transfer.openFromDashboard()
```

**Do**
```ts
const bank = await mockBank(page, { loggedIn: true })
await openTransfer(page, dashboard, transfer)
```
