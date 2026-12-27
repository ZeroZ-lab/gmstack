"""Check delivery through the real message bus with the project's in-memory UoW."""
from allocation.domain import events
from allocation.service_layer.messagebus import MessageBus
from tests.unit.test_handlers import FakeUnitOfWork

first, second, unrelated = [], [], []
bus = MessageBus(
    FakeUnitOfWork(),
    {events.OutOfStock: [first.append, second.append], events.Allocated: [unrelated.append]},
    {},
)
before = events.OutOfStock("sku-a")
after = events.OutOfStock("sku-b")
bus.handle(before)
bus.event_handlers[events.OutOfStock].pop()
bus.handle(after)
if first != [before, after] or second != [before] or unrelated:
    raise AssertionError("delivery did not match registered observers")
print("delivered to registered observers only")
