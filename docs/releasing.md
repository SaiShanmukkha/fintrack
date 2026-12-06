# Releases

Merges to `main` are handled by Release Please. It opens or updates a release PR from
Conventional Commit history. Merging that PR creates the GitHub release and starts the
Docker Hub image publishing job.

Configure a repository Actions secret named `RELEASE_PLEASE_TOKEN`:

1. In GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained
   tokens → Generate new token**.
2. Choose a descriptive name and expiration, then set **Resource owner** to the repository
   owner and **Repository access** to **Only select repositories → fintrack**.
3. Under **Repository permissions**, grant **Contents: Read and write** and **Pull requests:
   Read and write**, then generate and copy the token.
4. In the repository, open **Settings → Secrets and variables → Actions → New repository
   secret**. Set the name to `RELEASE_PLEASE_TOKEN`, paste the token as its value, and save.

You can also save it from an authenticated GitHub CLI session with
`gh secret set RELEASE_PLEASE_TOKEN --repo SaiShanmukkha/fintrack`; enter the token at the
prompt instead of putting it in a command argument. The workflow uses this token to create
release PRs; those PRs must trigger CI so the required branch checks can pass. The built-in
`GITHUB_TOKEN` does not trigger those workflows.

Docker publishing also needs `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`. Without those
Docker Hub secrets, the release and changelog are still created, while image publishing
is skipped.
