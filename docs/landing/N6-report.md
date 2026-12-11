# N6 UI correctness — implementation checkpoint

Attempt: `opps-landing-N6-1`. Base: `9fbb34f`. Status: **STOPPED; not accepted, not pushed**. The parent owns the cold STANDARDS review.

## Changes and evidence

- `9203e5e` adds context tests first; the meaningful red run was **1 failed, 3 passed**. The parent-rerender test observed **2 consumer renders**, expected 1.
- `7bd9652` memoises all nine provider values: state, dispatch, canUndo, canRedo, historyLimited, beginEdit, endEdit, cancelEdit, importPresetFile. The focused context run then passed **4/4**. After memoisation, the consumer stays at **1 render** across a parent rerender, no-op Undo, BEGIN_EDIT and END_EDIT with no exposed-value change.
- Context tests cover all history flags and callback identities; N5 zone inclusion/root edits and float/native-rate metadata; and the stable async preset-import callback's pending/completion state. N5 fields are carried by the state dependency. Real state updates still notify the single context's consumers.
- `d29af42` adds keyboard tests first: meaningful red run **4 failed, 1 passed**, covering touch/pen presses, touch-action and sticky pinning.
- Uncommitted keyboard implementation replaces the scroll listener, fixed positioning and placeholder with native sticky positioning; handles mouse/touch/pen press state through the existing pointercancel cleanup; and sets touch-action on the pad group. The drum player previews one-shot audio and has no held-note lifecycle here; cancellation clears held visual state.
- New e2e `pinned drum keyboard stays visible and plays after scrolling` loads the demo kit, pins, scrolls twice, checks viewport/hit-test geometry, presses a pad and checks the playback event and selected state. It has **not run**.

## Stop and proposed assertion disposition

The focused integrated run was **37 passed, 1 failed** across three files. The remaining failure is in the new `reserves touch gestures on the pad area` test. jsdom does not implement the touch-action CSS property in computed styles: a direct probe reports inline `none`, computed empty string and empty cssText. The real-browser e2e independently checks computed `touch-action: none`.

The brief requires stopping before changing an existing assertion. Request reviewer approval for this equivalent unit assertion correction:

Old:

```tsx
expect(screen.getByRole('group', { name: 'Drum keyboard' })).toHaveStyle({ touchAction: 'none' });
```

Proposed:

```tsx
expect(screen.getByRole('group', { name: 'Drum keyboard' }).style.touchAction).toBe('none');
```

No existing assertion was changed, deleted, skipped or weakened. The failed assertion remains in place.

A first typecheck also found a new test-fixture type error: the RESTORE_SESSION payload spreads AppState, whose drum samples lack RestoredProject's required originalIndex. The fixture needs to map each sample to `{ ...sample, originalIndex }`; no assertion change is needed for that correction. This remains unfixed at the stop.

## Gates and limitations

- G-local `npm run check`: **not run**. Separate `npm run typecheck`: **exit 2**, one fixture type error above.
- G-e2e production Chromium: **not run**.
- Mobile Chrome / Mobile Safari repeat-each=5: **not run**.
- macOS visual: **not run**; no baseline PNG modified.
- Fork Quality: **no push, no run id**. The new `drum-keyboard-pin.spec.ts` is absent from quality.yml's explicit browser-regressions list. The parent must take workflow inclusion to the owner; the workflow was not edited.
- Preserved the pre-existing untracked output folder; no e2e command has written to it.
- GRAPH and STATUS unchanged. No package changes, upstream actions, main-branch commits, or additional delegates.
- Vault Home/guide were read; no project page exists for this repository. No vault page was created because this delegated brief restricts writes to the assigned worktree; the parent owns any navigation update.

Next action: parent obtains the assertion disposition, then authorises continuation to correct the fixture, finish the keyboard implementation, run every gate, commit/push and inspect CI. N6 remains incomplete.
