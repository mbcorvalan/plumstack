import { describe, expect, it } from "vitest";
import { CreateContactInput } from "./contacts.ts";
import { ApiError, toValidationError } from "./errors.ts";

function validationErrorFor(body: unknown): ApiError {
  const result = CreateContactInput.safeParse(body);
  if (result.success) throw new Error("expected validation to fail");
  return toValidationError(result.error);
}

describe("toValidationError", () => {
  it("lists the messages of each invalid field", () => {
    const body = validationErrorFor({ name: "", email: "nope" });

    expect(body).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Some fields are invalid",
        fields: {
          name: ["Name is required"],
          email: ["Enter a valid email address"],
        },
      },
    });
  });

  it("only includes the fields that failed", () => {
    const body = validationErrorFor({ name: "Ada", email: "nope" });

    expect(Object.keys(body.error.fields ?? {})).toEqual(["email"]);
  });

  it("uses the form-level message when the body is not an object", () => {
    const body = validationErrorFor(null);

    expect(body.error.message).toMatch(/JSON object/);
    expect(body.error.fields).toEqual({});
  });

  it("produces a body that matches the ApiError schema", () => {
    const body = validationErrorFor({});

    expect(ApiError.safeParse(body).success).toBe(true);
  });
});
