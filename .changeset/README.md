# Changesets

Each change that partners should know about comes with a changeset: a short
Markdown file saying which version bump it needs and what changed, in words
for the people using the SDK. Add one with:

```sh
pnpm changeset
```

On `main`, the release workflow gathers them into a release pull request,
"Release @onseason/distribution-api-sdk <version>" (the new version and
CHANGELOG.md). Merging that pull request publishes to npm.

- **patch**: a fix, nothing changes for callers.
- **minor**: something new, or (before 1.0) a change callers must follow.
- **major**: after 1.0 only, a change callers must follow.
