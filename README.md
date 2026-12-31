# Packs for v-tama

The packs that [v-tama](https://v-tama.github.io/V-tama/) shows under **Settings > Find packs**.

This repository holds only links. Each pack stays in the repository of the person who made it, and the game reads its name, icon and description from there.

## Add your pack

1. In the game, make the pack with **Share as a pack**, and put it in a public GitHub repository. The [game's readme](https://github.com/V-tama/V-tama#sharing-packs-through-a-github-repository) shows how.
2. Read the [rules](RULES.md).
3. [Fill in the form](https://github.com/V-tama/packs/issues/new?template=add-pack.yml). A check answers in about a minute, and then a person looks at the pack.

When you change your pack later, the game shows the change within about 5 minutes. You do not have to send it in again.

## Fan packs

Some packs are made by fans and use characters that belong to others. They have a **Fan pack** label. They are unofficial, and neither they nor v-tama have any connection to the owners of those characters.

Something wrong with a pack? [Report it](https://github.com/V-tama/packs/issues/new?template=report.yml).

## For the people who look after the list

- **Approve a form:** add the label `approved`. The pack goes into [`packs.json`](packs.json) and the form closes. Only people with write access can approve.
- **Your own packs:** a form from someone with write access is listed at once, if the check finds no problems.
- **Take a pack out:** delete its entry in `packs.json`.
- **Add one by hand:** add an entry to `packs.json`.

```json
{
  "link": "https://github.com/name/repository",
  "tags": ["Animals"],
  "fan": false,
  "added": "2026-12-31"
}
```

The link can lead to a repository, a branch, a folder or a `.vtam` file. If the name of the branch has a slash in it, add it as `"branch": "the/branch"`.
