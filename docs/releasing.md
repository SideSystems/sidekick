# Releasing

```mermaid
flowchart LR
  main(["main"])

  subgraph stable["Stable: release.yml"]
    direction LR
    tag["Tag vX.Y.Z"] --> build["Build and sign<br>Windows + Linux"] --> check["Verify<br>latest.json"] --> release["GitHub release<br>vX.Y.Z"]
  end

  subgraph nightly["Nightly: nightly.yml, 02:00 UTC"]
    direction LR
    changed{"New commits<br>in main?"} -->|"yes"| nbuild["Build and sign<br>Windows + Linux"] --> ncheck["Verify<br>latest.json"] --> nrelease["Prerelease<br>nightly"]
    changed -->|"no"| skip["Skip"]
  end

  main --> tag
  main --> changed
  release --> sidekick(["SideKick updates"])
  release --> mirror["Copy to the old repository<br>until 2027-06-30"] --> old(["SideKick 0.8.41 and older updates"])
  nrelease --> snightly(["SideKick Nightly updates"])

  classDef green stroke:#0a9f4f,stroke-width:2px
  classDef purple stroke:#7d2ef0,stroke-width:2px
  class release,sidekick green
  class nrelease,snightly purple
```

Releases are built by GitHub Actions when a maintainer pushes a tag `vX.Y.Z`: the Windows installer, the Linux AppImage, their update
signatures and `latest.json` are published together as one GitHub release. The version in `package.json`, `src-tauri/Cargo.toml` and
`src-tauri/tauri.conf.json` must match the tag, and the notes come from `release-notes/<version>.md`; the workflow stops before
building when they do not. Each file is signed with the release key, and `latest.json` is checked against the key compiled into the
updater before anything is published.

To release: bump the three versions, add `release-notes/X.Y.Z.md`, merge to `main`, then push the tag `vX.Y.Z`. A manual run of the
Release workflow (Actions tab) is a dry run: it builds both platforms and keeps the files as workflow artifacts without publishing.

Nightly builds are published as a separate app, SideKick Nightly, that installs next to the stable one.
