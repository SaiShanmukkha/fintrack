# Releases

Merges to `main` are handled by Release Please. It opens or updates a release PR from
Conventional Commit history. Merging that PR creates the GitHub release and starts the
Docker Hub image publishing job.

Configure a repository Actions secret named `RELEASE_PLEASE_TOKEN`. Use a fine-grained
personal access token scoped to this repository with **Contents: Read and write** and
**Pull requests: Read and write**. The workflow uses this token to create release PRs;
those PRs must trigger CI so the required branch checks can pass. The built-in
`GITHUB_TOKEN` does not trigger those workflows.

Docker publishing also needs `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`. Without those
Docker Hub secrets, the release and changelog are still created, while image publishing
is skipped.
