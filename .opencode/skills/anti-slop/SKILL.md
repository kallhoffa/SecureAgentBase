---
name: anti-slop
description: Frontend code quality for AI agents. Use when writing or reviewing React components, pages, hooks, styles, or any client-side code. Prevents the patterns that make AI-generated code unmaintainable — generic naming, dead code, missing states, unnecessary abstractions, and AI-speak in comments. Load this before writing any new component or page.
---

# Anti-Slop: Frontend Code Quality

AI agents write code fast. This skill exists to make sure that code is also
worth reading. Slop is the gap between "it works" and "someone would want to
maintain this." Close it before the PR.

## The Slop Checklist

Before opening a PR, every component or page must pass all nine checks.

### 1. Real names, not placeholders

- `DashboardMetricsCard` not `MyComponent` or `FeatureCard`
- `useDiscordChannelList` not `useData` or `useCustomHook`
- `StagingDeployStatus` not `StatusBadge2`
- A reader should know what the file does from the name alone.

### 2. Every user-visible state is handled

A component that fetches or receives data must render all four:

- **Loading** — a skeleton, spinner, or text. Not a blank div.
- **Error** — a message the user can act on. Not a silent console.log.
- **Empty** — a helpful "nothing here yet" state. Not `null`.
- **Success** — the actual content.

If any of the four is missing, the component is broken in a state the
user will eventually hit. Write it now, not as a follow-up issue.

```jsx
// BAD — three states missing
const Tasks = () => {
  const [tasks, setTasks] = useState(null);
  useEffect(() => { fetchTasks().then(setTasks); }, []);
  return <div>{tasks.map(t => <Task key={t.id} {...t} />)}</div>;
  // crash on null, no error state, no empty state
};

// GOOD — all four states present
const Tasks = () => {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    fetchTasks().then(setTasks).catch(e => setError(e.message));
  }, []);
  if (error) return <ErrorBanner message={error} />;
  if (!tasks) return <TaskListSkeleton />;
  if (tasks.length === 0) return <EmptyState message="No tasks yet — create one to get started." />;
  return tasks.map(t => <Task key={t.id} {...t} />);
};
```

### 3. No AI-speak

Never write these words in comments, commit messages, variable names, or
user-facing text:

> "leverage", "seamless", "cutting-edge", "delve into", "comprehensive",
> "robust", "streamline", "revolutionize", "game-changer", "supercharge",
> "superior", "next-generation", "best-in-class", "powerful"

Comments should explain *why* the code does what it does, not describe what
it does in inflated language. If the comment could be deleted without losing
information, delete it.

```js
// BAD
// This comprehensive utility leverages the power of modern JavaScript to
// seamlessly facilitate the retrieval of user data from the API layer.

// GOOD
// Fetch the current user's profile; fall back to cached data on network
// failure so the dashboard still renders.
```

### 4. No dead code, no commented-out code, no `console.log` in production paths

- If it's unused, delete it. Git remembers it.
- If it's commented out, delete it. You have version control.
- `console.log` is fine during development. Strip it before the PR.
  `console.error` in catch blocks is acceptable — it aids debugging.

### 5. No unnecessary abstractions

- Don't create a `useFetchData` hook that wraps `fetch` if it's used once.
- Don't create a `Button` component if you use `<button>` twice.
- Don't create a `types.ts` file with one interface.
- **The rule**: abstraction earns its keep at 3+ usages. Below that, inline
  the code and move on.

### 6. Tailwind classes, not inline styles — and no dead classes

- Use the project's existing Tailwind classes.
- If a utility class exists (e.g. `text-gray-600`, `rounded-lg`), use it.
- Don't invent `style={{ color: '#4B5563' }}` when `text-gray-600` exists.
- Don't leave unused className strings from copy-pasted components.

### 7. Loading states and error boundaries are not optional

- A `<Suspense>` or skeleton for any async content.
- An `<ErrorBoundary>` around route-level components.
- A `<form>` that disables the submit button while pending.
- A retry affordance on failure (a "Try again" button, not just text).

### 8. Keys, refs, and effects: correct or absent

- List items: stable `key={item.id}`, never `key={index}` unless the list
  is static and never reordered.
- `useEffect` cleanup: if you subscribe, unsubscribe. If you start a timer,
  clear it. If you set up a listener, remove it.
- No `useEffect` that could be a plain calculation.
- No state that could be derived from props.

### 9. Accessibility is not a nice-to-have

- `<button>` for actions, `<a>` for navigation. Never a `<div>` with onClick.
- `aria-label` on icon-only buttons.
- `<label htmlFor={id}>` on form inputs, or wrap input in the label.
- Focus visible: don't remove outline without a replacement.
- Alt text on images that convey information; empty `alt=""` on decorative.

## The Slop Smell Test

If any of these are true, stop and refactor before continuing:

- The component is over 150 lines and could be split.
- There are more than 5 `useState` calls — consider a reducer or context.
- There are nested ternaries more than two levels deep.
- There are props that are never used in the component body.
- There are imports that aren't used.
- There are multiple `useEffect` calls that could be combined.
- The same JSX block appears in two places (extract a component).

## Enforcement

- ESLint's `react-hooks` rules catch effect and state issues.
- The project's test suite should cover all four states.
- The branding guide (`docs/branding.md`) governs copy; this skill governs
  code. When they overlap (error messages, empty states), the branding
  guide's honest-wording rules win.

## Quick Reference

| Slop pattern | Fix |
|---|---|
| `MyComponent`, `Foo`, `Bar` | Name it what it does |
| Blank div while loading | Skeleton or spinner |
| Silent error catch | Show an error message |
| Commented-out code | Delete it |
| `console.log` in prod path | Remove or use `console.error` in catch |
| Inline style duplicating a Tailwind class | Use the class |
| `key={index}` on dynamic list | Use `key={item.id}` |
| `<div onClick>` for a button | Use `<button>` |
| One-off "utility" hook | Inline the logic |
| 300-line component | Split by responsibility |
