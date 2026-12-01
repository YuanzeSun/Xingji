export class MinQueue {
  values = [];

  push(priority, value) {
    const values = this.values;
    let index = values.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (values[parent][0] <= priority) break;
      values[index] = values[parent];
      index = parent;
    }
    values[index] = [priority, value];
  }

  pop() {
    const values = this.values, first = values[0], last = values.pop();
    if (!values.length) return first;
    let index = 0;
    while (index * 2 + 1 < values.length) {
      let child = index * 2 + 1;
      if (child + 1 < values.length && values[child + 1][0] < values[child][0]) child++;
      if (last[0] <= values[child][0]) break;
      values[index] = values[child];
      index = child;
    }
    values[index] = last;
    return first;
  }
}
