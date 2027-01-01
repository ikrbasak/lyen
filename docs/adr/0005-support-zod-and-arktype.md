# Take any Standard Schema, and support Zod and ArkType

Input and output schemas are typed as Standard Schema, so core imports no validator. That standard says how to validate, but models also need a JSON Schema, and validators differ in how they describe themselves as one. Only Zod and ArkType are supported and tested, because both do this without a converter. Others may work, but a bug that only shows with them is not a bug of Lyen.
