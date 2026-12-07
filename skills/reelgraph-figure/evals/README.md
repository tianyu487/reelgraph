# Evals for reelgraph-figure

Each case runs inside a copy of `examples/figures` (with `npm install` done at the repository root),
because the prompts refer to its diagrams and data files. With Claude Code:

```bash
cp -R examples/figures /tmp/eval-figures      # already holds .claude/skills/reelgraph-figure
cd /tmp/eval-figures
claude plugin eval /path/to/reelgraph/skills/reelgraph-figure --allow-tools Write,Edit,Bash
```

The graders are statements about the produced code and the commands run; a run without the skill
is the baseline.
