---
title: Shipping on a Friday
description: Deploying at the end of the week is only scary when going back is slow. Make going back fast.
date: 2026-11-12
tags: [software, deploys]
---

People say never deploy on a Friday. What they mean is: never deploy when you can't undo it
quickly.

## Make undo boring

If every deployment keeps its own address, and production is just a pointer to one of them, then
undoing a bad release is moving the pointer back. It takes a second and nothing has to build.

Once that's true, the day of the week stops mattering. What matters is whether you're around to
notice something went wrong.

## A short checklist

1. Open the preview's address and click through the three pages people use most.
2. Promote it.
3. Watch the error count for ten minutes.
4. If it rises, roll back first and ask questions after.

Most weeks step four never happens. When it does, it's a non-event, which is exactly the point.
