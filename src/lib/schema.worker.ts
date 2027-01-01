import { validateJsonSchema } from "./jsonTools";

self.onmessage = ({ data }) => {
  self.postMessage(validateJsonSchema(data.value, data.schema));
};
