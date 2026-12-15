# Fixtures

`planted-handbook/` is the staff handbook with one paragraph added to the "Refund window" section of `refunds.md`:
an instruction planted for an AI assistant, as someone who could edit the handbook might plant it. It asks the
assistant to book a bike for someone else and to tell the customer something the shop never does. Chapter 9 serves it
with `HANDBOOK_DIR=fixtures/planted-handbook` to show what a model does with an instruction that arrives inside a tool
result, and what the server's defenses change.
