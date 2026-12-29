// Node runs each test file in its own process, including direct --test runs.
import { isolateFixtureGit } from "../scripts/fixture-git.mjs";

isolateFixtureGit(process.env);
